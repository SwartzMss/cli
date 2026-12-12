import { access, realpath, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { resolve } from "node:path";
import { CliError } from "../../../utils/errors.js";
import { inspectCoreInputs, type CoreInputInspection } from "../elf/inspect.js";
import {
  getMiArray,
  getMiObject,
  getMiString,
  quoteMiString,
  type MiRecord,
  type MiValue,
} from "../gdb/mi-parser.js";
import {
  GdbMiCommandError,
  withGdbMi,
  type GdbMiClient,
} from "../gdb/mi-client.js";
import { requireGdbVersion } from "../toolchain.js";
import {
  assertAnalysisInputsUnchanged,
  createAnalysisSession,
  readAnalysisSession,
  writeSessionEvidence,
  type AnalysisManifest,
  type AnalysisSettings,
} from "./session-store.js";

export interface CoreAnalysisOptions {
  readonly corePath: string;
  readonly executablePath: string;
  readonly gdbPath?: string;
  readonly gdbTimeoutMs?: number;
  readonly sysroot?: string;
  readonly solibSearchPath?: readonly string[];
  readonly sourceRoot?: string;
}

function objectValue(value: MiValue | undefined): Readonly<Record<string, MiValue>> {
  return getMiObject(value) ?? {};
}

function stringField(
  value: Readonly<Record<string, MiValue>>,
  field: string,
): string | undefined {
  return getMiString(value[field]);
}

function arrayField(
  value: Readonly<Record<string, MiValue>>,
  field: string,
): readonly MiValue[] {
  return getMiArray(value[field]);
}

function normalizeFrame(value: MiValue): Record<string, unknown> {
  const frame = objectValue(value);
  const args = arrayField(frame, "args").map((argument) => {
    const item = objectValue(argument);
    return {
      ...(stringField(item, "name") ? { name: stringField(item, "name") } : {}),
      ...(stringField(item, "value") ? { value: stringField(item, "value") } : {}),
    };
  });

  return {
    ...(stringField(frame, "level") ? { level: Number(stringField(frame, "level")) } : {}),
    ...(stringField(frame, "addr") ? { address: stringField(frame, "addr") } : {}),
    ...(stringField(frame, "func") ? { function: stringField(frame, "func") } : {}),
    ...(stringField(frame, "file") ? { file: stringField(frame, "file") } : {}),
    ...(stringField(frame, "fullname") ? { fullPath: stringField(frame, "fullname") } : {}),
    ...(stringField(frame, "line") ? { line: Number(stringField(frame, "line")) } : {}),
    ...(stringField(frame, "arch") ? { architecture: stringField(frame, "arch") } : {}),
    ...(args.length > 0 ? { arguments: args } : {}),
  };
}

function normalizeFrames(record: MiRecord): readonly Record<string, unknown>[] {
  const stack = getMiArray(record.results?.stack);
  return stack.map((entry) => {
    const item = objectValue(entry);
    const frame = item.frame ?? entry;
    return normalizeFrame(frame);
  });
}

function normalizeThreads(record: MiRecord): readonly Record<string, unknown>[] {
  return getMiArray(record.results?.threads).map((entry) => {
    const thread = objectValue(entry);
    const frame = thread.frame;
    return {
      id: stringField(thread, "id"),
      ...(stringField(thread, "target-id") ? { targetId: stringField(thread, "target-id") } : {}),
      ...(stringField(thread, "name") ? { name: stringField(thread, "name") } : {}),
      ...(stringField(thread, "state") ? { state: stringField(thread, "state") } : {}),
      ...(frame ? { frame: normalizeFrame(frame) } : {}),
    };
  });
}

function normalizeLibraries(record: MiRecord): readonly Record<string, unknown>[] {
  return getMiArray(record.results?.["shared-libraries"]).map((entry) => {
    const library = objectValue(entry);
    return {
      ...(stringField(library, "id") ? { id: stringField(library, "id") } : {}),
      ...(stringField(library, "target-name") ? { targetName: stringField(library, "target-name") } : {}),
      ...(stringField(library, "host-name") ? { hostName: stringField(library, "host-name") } : {}),
      ...(stringField(library, "symbols-loaded") ? { symbolsLoaded: stringField(library, "symbols-loaded") === "1" } : {}),
      ...(stringField(library, "thread-group") ? { threadGroup: stringField(library, "thread-group") } : {}),
    };
  });
}

const LINUX_SIGNAL_NAMES: Readonly<Record<number, string>> = {
  1: "SIGHUP",
  2: "SIGINT",
  3: "SIGQUIT",
  4: "SIGILL",
  5: "SIGTRAP",
  6: "SIGABRT",
  7: "SIGBUS",
  8: "SIGFPE",
  9: "SIGKILL",
  10: "SIGUSR1",
  11: "SIGSEGV",
  12: "SIGUSR2",
  13: "SIGPIPE",
  14: "SIGALRM",
  15: "SIGTERM",
  16: "SIGSTKFLT",
  17: "SIGCHLD",
  18: "SIGCONT",
  19: "SIGSTOP",
  20: "SIGTSTP",
  21: "SIGTTIN",
  22: "SIGTTOU",
  23: "SIGURG",
  24: "SIGXCPU",
  25: "SIGXFSZ",
  26: "SIGVTALRM",
  27: "SIGPROF",
  28: "SIGWINCH",
  29: "SIGIO",
  30: "SIGPWR",
  31: "SIGSYS",
};

async function collectStopInfo(client: GdbMiClient): Promise<Record<string, unknown> | null> {
  const stop = normalizeStopRecord(client.notifications);
  if (stop?.signal) return stop;

  // On Linux, GDB exposes the Core's siginfo_t through the $_siginfo
  // convenience variable. Prefer this structured value when available.
  try {
    const signalRecord = await client.command("-data-evaluate-expression $_siginfo.si_signo");
    const signalNumber = Number(getMiString(signalRecord.results?.value));
    const signal = LINUX_SIGNAL_NAMES[signalNumber];
    if (signal) {
      return {
        ...(stop ?? {}),
        reason: stop?.reason ?? "signal-received",
        signal,
      };
    }
  } catch {
    // Older GDB builds or Core files without NT_SIGINFO may not expose $_siginfo.
  }

  // GDB does not consistently attach the original signal to the MI *stopped
  // record when a Core file is selected. "info program" is a stable fallback.
  const streamStart = client.streams.length;
  try {
    await client.command(`-interpreter-exec console ${quoteMiString("info program")}`);
  } catch {
    return stop;
  }

  const output = client.streams
    .slice(streamStart)
    .filter((record) => record.kind === "console")
    .map((record) => record.stream ?? "")
    .join("");
  const signalMatch = output.match(/Program terminated with signal ([A-Z0-9]+)/);
  if (!signalMatch) return stop;

  const signalLine = output.slice(signalMatch.index ?? 0).split("\n", 1)[0] ?? "";
  const commaIndex = signalLine.indexOf(",");
  const signalMeaning = commaIndex >= 0 ? signalLine.slice(commaIndex + 1).trim() : "";
  return {
    ...(stop ?? {}),
    reason: stop?.reason ?? "signal-received",
    signal: signalMatch[1],
    ...(signalMeaning ? { signalMeaning } : {}),
  };
}

function normalizeStopRecord(records: readonly MiRecord[]): Record<string, unknown> | null {
  const stopped = [...records].reverse().find(
    (record) => record.kind === "exec" && record.recordClass === "stopped",
  );
  if (!stopped) return null;
  const values = stopped.results ?? {};
  return {
    ...(getMiString(values.reason) ? { reason: getMiString(values.reason) } : {}),
    ...(getMiString(values["signal-name"]) ? { signal: getMiString(values["signal-name"]) } : {}),
    ...(getMiString(values["signal-meaning"]) ? { signalMeaning: getMiString(values["signal-meaning"]) } : {}),
    ...(getMiString(values["thread-id"]) ? { threadId: getMiString(values["thread-id"]) } : {}),
    ...(getMiString(values["stopped-threads"]) ? { stoppedThreads: getMiString(values["stopped-threads"]) } : {}),
  };
}

function normalizeGdbError(error: unknown): never {
  if (error instanceof CliError) throw error;
  if (error instanceof GdbMiCommandError) {
    throw new CliError(
      "GDB_EXECUTION_FAILED",
      "GDB could not complete the requested Core analysis operation.",
      {
        hint: "Check that the executable, Core, symbols and target libraries belong to the same build.",
        details: {
          command: error.command,
          gdbMessage: error.gdbMessage,
        },
      },
    );
  }
  throw new CliError(
    "GDB_EXECUTION_FAILED",
    "The GDB Core analysis operation failed.",
    {
      hint: "Check the GDB executable and inspect the Core/ELF compatibility.",
      details: { cause: error instanceof Error ? error.message : String(error) },
    },
  );
}

async function loadCore(
  client: GdbMiClient,
  corePath: string,
  executablePath: string,
  settings: AnalysisSettings,
): Promise<void> {
  await client.command("-gdb-set pagination off");
  await client.command("-gdb-set confirm off");
  // This must be set before loading the executable/Core: never run target-provided
  // auto-load scripts while inspecting an untrusted crash artifact.
  await client.command("-gdb-set auto-load off");
  await client.command("-gdb-set print elements 200");

  if (settings.sysroot) {
    await client.command(`-gdb-set sysroot ${quoteMiString(settings.sysroot)}`);
  }
  if (settings.solibSearchPath?.length) {
    await client.command(
      `-gdb-set solib-search-path ${quoteMiString(settings.solibSearchPath.join(":"))}`,
    );
  }
  if (settings.sourceRoot) {
    await client.command(`-environment-directory ${quoteMiString(settings.sourceRoot)}`);
  }

  await client.command(`-file-exec-and-symbols ${quoteMiString(executablePath)}`);
  if (/[\r\n]/.test(corePath)) {
    throw new CliError("INVALID_ARGUMENTS", "The Core path must not contain a line break.");
  }
  const openCore = (filename: string) =>
    client.command(`-interpreter-exec console ${quoteMiString("core-file " + filename)}`);
  if (!/[\s"'\\]/.test(corePath)) {
    await openCore(corePath);
    return;
  }

  const quotedPath = `"${corePath.replace(/["\\]/g, "\\$&")}"`;
  try {
    await openCore(quotedPath);
  } catch (error) {
    // Older GDB treats the outer quotes as filename characters. Only retry
    // when its diagnostic confirms it tried to open that literal filename.
    if (!(error instanceof GdbMiCommandError) ||
        !error.gdbMessage.endsWith(`${quotedPath}: No such file or directory.`)) {
      throw error;
    }
    await openCore(corePath);
  }
}

async function withLoadedCore<T>(
  manifest: Pick<AnalysisManifest, "core" | "executable" | "settings">,
  operation: (client: GdbMiClient) => Promise<T>,
): Promise<T> {
  try {
    return await withGdbMi(
      {
        executable: manifest.settings.gdbPath,
        timeoutMs: manifest.settings.gdbTimeoutMs,
      },
      async (client) => {
        await loadCore(
          client,
          manifest.core.path,
          manifest.executable.path,
          manifest.settings,
        );
        return operation(client);
      },
    );
  } catch (error) {
    normalizeGdbError(error);
  }
}

function validateThreadId(threadId: string): string {
  if (!/^[1-9][0-9]*$/.test(threadId)) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "Thread ID must be a positive integer.",
      { hint: "Use a thread ID returned by debug core threads.", exitCode: 2 },
    );
  }
  return threadId;
}

function validateFrameLevel(frameLevel: number): number {
  if (!Number.isSafeInteger(frameLevel) || frameLevel < 0 || frameLevel > 1000) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "Frame level must be an integer between 0 and 1000.",
      { hint: "Use a frame level returned by debug core backtrace.", exitCode: 2 },
    );
  }
  return frameLevel;
}

function assertLinuxHost(): void {
  if (process.platform !== "linux") {
    throw new CliError(
      "UNSUPPORTED_PLATFORM",
      "Linux Core Dump analysis is currently supported only on Linux hosts.",
      {
        hint: "Run engineer-cli debug core commands in the Linux environment that has the target GDB toolchain.",
        exitCode: 2,
      },
    );
  }
}

async function normalizeDirectory(
  pathValue: string | undefined,
  label: string,
): Promise<string | undefined> {
  if (pathValue === undefined) return undefined;
  try {
    const path = await realpath(pathValue);
    const fileStat = await stat(path);
    if (!fileStat.isDirectory()) throw new Error("Not a directory");
    await access(path, constants.R_OK | constants.X_OK);
    return path;
  } catch {
    throw new CliError(
      "DEBUG_DIRECTORY_NOT_FOUND",
      `The configured ${label} directory does not exist or is not readable.`,
      {
        hint: `Check the ${label} path and directory permissions.`,
        details: { path: pathValue },
        exitCode: 2,
      },
    );
  }
}

function normalizeGdbPath(pathValue: string): string {
  // Bare command names are resolved through PATH. Explicit relative or absolute
  // paths are frozen to an absolute path so a later session command is independent
  // of the caller's current working directory.
  return pathValue.includes("/") ? resolve(pathValue) : pathValue;
}

async function loadSession(analysisId: string): Promise<AnalysisManifest> {
  assertLinuxHost();
  const manifest = await readAnalysisSession(analysisId);
  await assertAnalysisInputsUnchanged(manifest);
  return manifest;
}

export async function inspectCore(
  corePath: string,
  executablePath: string,
): Promise<CoreInputInspection> {
  assertLinuxHost();
  return inspectCoreInputs(corePath, executablePath);
}

export async function analyzeCore(
  options: CoreAnalysisOptions,
) {
  assertLinuxHost();
  const inspection = await inspectCoreInputs(
    options.corePath,
    options.executablePath,
  );
  const gdbPath = normalizeGdbPath(options.gdbPath ?? "gdb");
  const gdbVersion = await requireGdbVersion(gdbPath);
  const [sysroot, sourceRoot] = await Promise.all([
    normalizeDirectory(options.sysroot, "sysroot"),
    normalizeDirectory(options.sourceRoot, "source root"),
  ]);
  const solibSearchPath = options.solibSearchPath?.length
    ? await Promise.all(
        options.solibSearchPath.map(async (path) => {
          const normalized = await normalizeDirectory(path, "shared-library search");
          if (!normalized) throw new Error("A shared-library directory is required.");
          return normalized;
        }),
      )
    : undefined;
  const settings: AnalysisSettings = {
    gdbPath,
    gdbVersion,
    gdbTimeoutMs: options.gdbTimeoutMs ?? 60_000,
    ...(sysroot ? { sysroot } : {}),
    ...(solibSearchPath ? { solibSearchPath } : {}),
    ...(sourceRoot ? { sourceRoot } : {}),
  };

  const temporaryManifest = {
    core: inspection.core,
    executable: inspection.executable,
    settings,
  };

  const initial = await withLoadedCore(
    temporaryManifest,
    async (client) => {
      const threadRecord = await client.command("-thread-info");
      const threads = normalizeThreads(threadRecord);
      const currentThreadId =
        getMiString(threadRecord.results?.["current-thread-id"]) ??
        (threads[0]?.id as string | undefined);

      let initialBacktrace: readonly Record<string, unknown>[] = [];
      if (currentThreadId && /^[1-9][0-9]*$/.test(currentThreadId)) {
        await client.command(`-thread-select ${currentThreadId}`);
        const backtraceRecord = await client.command("-stack-list-frames");
        initialBacktrace = normalizeFrames(backtraceRecord);
      }

      const libraryRecord = await client.command("-file-list-shared-libraries");
      return {
        stop: await collectStopInfo(client),
        currentThreadId: currentThreadId ?? null,
        threads,
        initialBacktrace,
        libraries: normalizeLibraries(libraryRecord),
        gdbWarnings: client.streams
          .filter((record) => record.kind === "log")
          .map((record) => record.stream ?? "")
          .filter(Boolean)
          .slice(0, 50),
      };
    },
  );

  const manifest = await createAnalysisSession({
    core: inspection.core,
    executable: inspection.executable,
    settings,
  });

  await writeSessionEvidence(manifest.analysisId, "initial.json", {
    inspection,
    ...initial,
  });
  await writeSessionEvidence(manifest.analysisId, "threads.json", {
    threads: initial.threads,
    currentThreadId: initial.currentThreadId,
  });
  await writeSessionEvidence(manifest.analysisId, "libraries.json", {
    libraries: initial.libraries,
  });
  if (initial.currentThreadId) {
    await writeSessionEvidence(
      manifest.analysisId,
      `backtrace-thread-${initial.currentThreadId}.json`,
      {
        threadId: initial.currentThreadId,
        frames: initial.initialBacktrace,
      },
    );
  }

  return {
    analysisId: manifest.analysisId,
    createdAt: manifest.createdAt,
    architecture: inspection.architecture,
    core: {
      path: inspection.core.path,
      size: inspection.core.size,
    },
    executable: {
      path: inspection.executable.path,
      size: inspection.executable.size,
      ...(inspection.executable.buildId
        ? { buildId: inspection.executable.buildId }
        : {}),
    },
    gdb: {
      path: settings.gdbPath,
      version: settings.gdbVersion,
    },
    stop: initial.stop,
    currentThreadId: initial.currentThreadId,
    threadCount: initial.threads.length,
    initialBacktrace: initial.initialBacktrace,
    libraryCount: initial.libraries.length,
    warnings: [
      ...inspection.warnings,
      ...(initial.gdbWarnings.length ? initial.gdbWarnings : []),
    ],
  };
}

export async function getCoreThreads(analysisId: string) {
  const manifest = await loadSession(analysisId);
  const data = await withLoadedCore(manifest, async (client) => {
    const record = await client.command("-thread-info");
    return {
      currentThreadId: getMiString(record.results?.["current-thread-id"]) ?? null,
      threads: normalizeThreads(record),
    };
  });
  await writeSessionEvidence(analysisId, "threads.json", data);
  return { analysisId, ...data };
}

export async function getCoreBacktrace(
  analysisId: string,
  threadId: string,
  allFrames = true,
) {
  const manifest = await loadSession(analysisId);
  const selectedThread = validateThreadId(threadId);
  const data = await withLoadedCore(manifest, async (client) => {
    await client.command(`-thread-select ${selectedThread}`);
    const record = await client.command("-stack-list-frames");
    return {
      threadId: selectedThread,
      frames: normalizeFrames(record),
    };
  });
  if (allFrames) {
    await writeSessionEvidence(
      analysisId,
      `backtrace-thread-${selectedThread}.json`,
      data,
    );
  }
  return { analysisId, ...data };
}

export async function getCoreBacktraces(analysisId: string) {
  const manifest = await loadSession(analysisId);
  const data = await withLoadedCore(manifest, async (client) => {
    const threadRecord = await client.command("-thread-info");
    const threads = normalizeThreads(threadRecord);
    const backtraces: { threadId: string; frames: readonly Record<string, unknown>[] }[] = [];

    for (const thread of threads) {
      const threadId = typeof thread.id === "string" ? thread.id : "";
      if (!/^[1-9][0-9]*$/.test(threadId)) continue;
      await client.command(`-thread-select ${threadId}`);
      const record = await client.command("-stack-list-frames");
      backtraces.push({
        threadId,
        frames: normalizeFrames(record),
      });
    }

    return { threads, backtraces };
  });

  for (const backtrace of data.backtraces) {
    await writeSessionEvidence(
      analysisId,
      `backtrace-thread-${backtrace.threadId}.json`,
      backtrace,
    );
  }
  return { analysisId, ...data };
}

export async function getCoreFrame(
  analysisId: string,
  threadId: string,
  frameLevel: number,
  includeLocals: boolean,
) {
  const manifest = await loadSession(analysisId);
  const selectedThread = validateThreadId(threadId);
  const selectedFrame = validateFrameLevel(frameLevel);

  const data = await withLoadedCore(manifest, async (client) => {
    await client.command(`-thread-select ${selectedThread}`);
    await client.command(`-stack-select-frame ${selectedFrame}`);
    const frameRecord = await client.command("-stack-info-frame");
    const frame = objectValue(frameRecord.results?.frame);
    let locals: readonly MiValue[] = [];
    let argumentsList: readonly MiValue[] = [];

    if (includeLocals) {
      const localsRecord = await client.command("-stack-list-locals --simple-values");
      locals = getMiArray(localsRecord.results?.locals);

      const argumentsRecord = await client.command(
        `-stack-list-arguments --simple-values ${selectedFrame} ${selectedFrame}`,
      );
      const stackArgs = getMiArray(argumentsRecord.results?.["stack-args"]);
      const argsFrame = stackArgs
        .map((entry) => objectValue(entry))
        .find((entry) => Number(stringField(entry, "level")) === selectedFrame);
      if (argsFrame) {
        argumentsList = getMiArray(argsFrame.args);
      }
    }

    return {
      threadId: selectedThread,
      frameLevel: selectedFrame,
      frame: normalizeFrame(frame),
      ...(includeLocals ? { locals, arguments: argumentsList } : {}),
    };
  });

  await writeSessionEvidence(
    analysisId,
    `frame-thread-${selectedThread}-frame-${selectedFrame}.json`,
    data,
  );
  return { analysisId, ...data };
}

export async function getCoreRegisters(
  analysisId: string,
  threadId: string,
) {
  const manifest = await loadSession(analysisId);
  const selectedThread = validateThreadId(threadId);
  const data = await withLoadedCore(manifest, async (client) => {
    await client.command(`-thread-select ${selectedThread}`);
    const namesRecord = await client.command("-data-list-register-names");
    const valuesRecord = await client.command("-data-list-register-values x");
    const names = getMiArray(namesRecord.results?.["register-names"]);
    const values = getMiArray(valuesRecord.results?.["register-values"]);
    const registers = values.map((entry) => {
      const value = objectValue(entry);
      const index = Number(stringField(value, "number"));
      return {
        index,
        name: typeof names[index] === "string" ? names[index] : "",
        value: stringField(value, "value") ?? null,
      };
    }).filter((register) => register.name || register.value !== null);

    return { threadId: selectedThread, registers };
  });

  await writeSessionEvidence(
    analysisId,
    `registers-thread-${selectedThread}.json`,
    data,
  );
  return { analysisId, ...data };
}

export async function getCoreLibraries(analysisId: string) {
  const manifest = await loadSession(analysisId);
  const data = await withLoadedCore(manifest, async (client) => {
    const record = await client.command("-file-list-shared-libraries");
    return { libraries: normalizeLibraries(record) };
  });
  await writeSessionEvidence(analysisId, "libraries.json", data);
  return { analysisId, ...data };
}

export async function getCoreAnalysisEvidence(analysisId: string) {
  const manifest = await readAnalysisSession(analysisId);
  await assertAnalysisInputsUnchanged(manifest);
  return { manifest };
}

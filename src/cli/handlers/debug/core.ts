import { mkdir, writeFile } from "node:fs/promises";
import { delimiter, dirname, resolve } from "node:path";
import { CliError } from "../../../utils/errors.js";
import {
  analyzeCore,
  getCoreBacktrace,
  getCoreBacktraces,
  getCoreFrame,
  getCoreLibraries,
  getCoreRegisters,
  getCoreThreads,
  inspectCore,
} from "../../../runtime/debug/core/analyzer.js";
import {
  listSessionEvidence,
  readAnalysisSession,
  writeSessionExport,
} from "../../../runtime/debug/core/session-store.js";

function parseGdbTimeout(value?: string): number {
  if (value === undefined) return 60_000;
  if (!/^[0-9]+$/.test(value)) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "GDB timeout must be an integer number of milliseconds.",
      { hint: "Use --gdb-timeout with a value between 1000 and 300000.", exitCode: 2 },
    );
  }
  const timeout = Number(value);
  if (!Number.isSafeInteger(timeout) || timeout < 1000 || timeout > 300_000) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "GDB timeout is outside the supported range.",
      { hint: "Use --gdb-timeout with a value between 1000 and 300000.", exitCode: 2 },
    );
  }
  return timeout;
}

function parseSolibSearchPath(value?: string): readonly string[] | undefined {
  if (value === undefined) return undefined;
  const paths = value.split(delimiter).map((item) => item.trim()).filter(Boolean);
  if (paths.length === 0) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "The shared-library search path must contain at least one directory.",
      { hint: "Provide one or more directories separated by the platform path delimiter.", exitCode: 2 },
    );
  }
  return paths;
}

export async function handleCoreInspect(corePath: string, executablePath: string) {
  return inspectCore(corePath, executablePath);
}

export async function handleCoreAnalyze(options: {
  readonly core: string;
  readonly exe: string;
  readonly gdb?: string;
  readonly gdbTimeout?: string;
  readonly sysroot?: string;
  readonly solibSearchPath?: string;
  readonly sourceRoot?: string;
}) {
  const solibSearchPath = options.solibSearchPath
    ? parseSolibSearchPath(options.solibSearchPath)
    : undefined;

  return analyzeCore({
    corePath: options.core,
    executablePath: options.exe,
    ...(options.gdb ? { gdbPath: options.gdb } : {}),
    gdbTimeoutMs: parseGdbTimeout(options.gdbTimeout),
    ...(options.sysroot ? { sysroot: options.sysroot } : {}),
    ...(solibSearchPath ? { solibSearchPath } : {}),
    ...(options.sourceRoot ? { sourceRoot: options.sourceRoot } : {}),
  });
}

export async function handleCoreThreads(analysisId: string) {
  return getCoreThreads(analysisId);
}

export async function handleCoreBacktrace(
  analysisId: string,
  options: { readonly thread?: string; readonly all?: boolean },
) {
  if (options.all === true && options.thread !== undefined) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "Use either --all or --thread, not both.",
      { hint: "Use --all to inspect every thread, or --thread <id> for one thread.", exitCode: 2 },
    );
  }
  if (options.all === true) return getCoreBacktraces(analysisId);
  if (!options.thread) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "A thread ID is required unless --all is specified.",
      { hint: "Use --thread <id> or --all.", exitCode: 2 },
    );
  }
  return getCoreBacktrace(analysisId, options.thread);
}

export async function handleCoreFrame(
  analysisId: string,
  options: { readonly thread: string; readonly frame: string; readonly locals?: boolean },
) {
  if (!/^[0-9]+$/.test(options.frame)) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "Frame level must be a non-negative integer.",
      { hint: "Use a frame level returned by debug core backtrace.", exitCode: 2 },
    );
  }
  return getCoreFrame(
    analysisId,
    options.thread,
    Number(options.frame),
    options.locals === true,
  );
}

export async function handleCoreRegisters(analysisId: string, thread: string) {
  return getCoreRegisters(analysisId, thread);
}

export async function handleCoreLibraries(analysisId: string) {
  return getCoreLibraries(analysisId);
}

function renderMarkdown(bundle: {
  readonly manifest: unknown;
  readonly evidence: readonly { name: string; data: unknown }[];
}): string {
  const json = JSON.stringify(bundle, null, 2);
  const longestFence = Math.max(
    0,
    ...Array.from(json.matchAll(/`+/g), (match) => match[0].length),
  );
  const fence = "`".repeat(Math.max(3, longestFence + 1));

  return [
    "# Core Dump Analysis Evidence",
    "",
    "This report contains collected debugger evidence. It does not independently establish a root cause.",
    "",
    "## Analysis Session",
    "",
    `Analysis ID: ${(bundle.manifest as { analysisId: string }).analysisId}`,
    "",
    "## Evidence Bundle",
    "",
    `${fence}json`,
    json,
    fence,
    "",
  ].join("\n");
}

async function writeExternalExport(pathValue: string, content: string): Promise<string> {
  const path = resolve(pathValue);
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, content, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    return path;
  } catch (error) {
    const code = error !== null && typeof error === "object" && "code" in error
      ? error.code
      : undefined;
    if (code === "EEXIST") {
      throw new CliError(
        "EXPORT_ALREADY_EXISTS",
        "The requested export file already exists.",
        {
          hint: "Choose a different output path; engineer-cli does not overwrite an existing export.",
          details: { path },
          exitCode: 2,
        },
      );
    }
    throw new CliError(
      "EXPORT_WRITE_FAILED",
      "Failed to write the Core analysis export.",
      {
        hint: "Check the output directory permissions and available disk space.",
        details: { path, cause: error instanceof Error ? error.message : String(error) },
      },
    );
  }
}

export async function handleCoreExport(
  analysisId: string,
  options: { readonly format?: string; readonly output?: string },
) {
  const format = options.format ?? "markdown";
  if (format !== "markdown" && format !== "json") {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "The export format is not supported.",
      { hint: "Use --format markdown or --format json.", exitCode: 2 },
    );
  }

  const manifest = await readAnalysisSession(analysisId);
  const evidence = await listSessionEvidence(analysisId);
  const bundle = { manifest, evidence };
  const content = format === "json"
    ? `${JSON.stringify(bundle, null, 2)}\n`
    : renderMarkdown(bundle);
  const fileName = format === "json" ? "core-analysis.json" : "core-report.md";
  const path = options.output
    ? await writeExternalExport(options.output, content)
    : await writeSessionExport(analysisId, fileName, content);

  return {
    analysisId,
    format,
    path,
    bytes: Buffer.byteLength(content, "utf8"),
    evidenceCount: evidence.length,
  };
}

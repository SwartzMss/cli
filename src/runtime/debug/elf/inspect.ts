import { access, realpath, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { runCommand, type ProcessResult } from "../../../utils/process/run-command.js";
import { CliError } from "../../../utils/errors.js";

export interface ElfFileMetadata {
  readonly path: string;
  readonly size: number;
  readonly mtimeMs: number;
  readonly device: number;
  readonly inode: number;
  readonly elfClass: string;
  readonly dataEncoding: string;
  readonly type: string;
  readonly machine: string;
  readonly buildId?: string;
  readonly embeddedDebugInfo?: boolean;
}

export interface CoreInputInspection {
  readonly core: ElfFileMetadata;
  readonly executable: ElfFileMetadata;
  readonly architecture: {
    readonly elfClass: string;
    readonly dataEncoding: string;
    readonly machine: string;
  };
  readonly compatible: boolean;
  readonly warnings: readonly string[];
}

interface ReadElfOptions {
  readonly executable?: string;
  readonly timeoutMs?: number;
}

function parseField(output: string, name: string): string | undefined {
  const match = output.match(new RegExp(`^\\s*${name}:\\s*(.+?)\\s*$`, "m"));
  return match?.[1];
}

function parseBuildId(output: string): string | undefined {
  return output.match(/^\\s*Build ID:\\s*([0-9a-f]+)\\s*$/im)?.[1];
}

function normalizeMachine(value: string): string {
  return value.trim().replace(/\\s+/g, " ").toLowerCase();
}

async function resolveRegularFile(pathValue: string, label: string) {
  if (!pathValue.trim()) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      `${label} path must not be empty.`,
      { hint: `Provide a valid ${label.toLowerCase()} file path.`, exitCode: 2 },
    );
  }

  let path: string;
  try {
    path = await realpath(pathValue);
    await access(path, constants.R_OK);
  } catch {
    throw new CliError(
      label === "Core" ? "CORE_NOT_FOUND" : "EXECUTABLE_NOT_FOUND",
      `${label} file does not exist or is not readable.`,
      {
        hint: `Check the ${label.toLowerCase()} path and file permissions.`,
        details: { path: pathValue },
        exitCode: 2,
      },
    );
  }

  const fileStat = await stat(path).catch(() => undefined);
  if (!fileStat?.isFile()) {
    throw new CliError(
      label === "Core" ? "CORE_NOT_FOUND" : "EXECUTABLE_NOT_FOUND",
      `${label} path must refer to a regular file.`,
      {
        hint: `Provide a regular ${label.toLowerCase()} file.`,
        details: { path },
        exitCode: 2,
      },
    );
  }

  return { path, fileStat };
}

async function runReadElf(
  readelf: string,
  args: readonly string[],
  timeoutMs: number,
  filePath: string,
): Promise<string> {
  let result: ProcessResult;
  try {
    result = await runCommand(readelf, args, {
      timeoutMs,
      maxBufferBytes: 1024 * 1024,
    });
  } catch (error) {
    const missing = error !== null && typeof error === "object" &&
      "code" in error && error.code === "ENOENT";
    throw new CliError(
      missing ? "READELF_NOT_FOUND" : "ELF_INSPECTION_FAILED",
      missing
        ? "The readelf executable could not be found."
        : "Failed to execute readelf while inspecting an ELF file.",
      {
        hint: missing
          ? "Install GNU binutils or provide readelf on PATH."
          : "Check the readelf installation and retry.",
        details: { executable: readelf, cause: error instanceof Error ? error.message : String(error) },
      },
    );
  }

  if (result.timedOut) {
    throw new CliError(
      "ELF_INSPECTION_FAILED",
      "readelf timed out while inspecting an ELF file.",
      {
        hint: "Retry with a larger --gdb-timeout or check the file system.",
        retryable: true,
        details: { filePath, timeoutMs },
      },
    );
  }

  if (result.exitCode !== 0) {
    throw new CliError(
      "ELF_INSPECTION_FAILED",
      "readelf could not parse the supplied ELF file.",
      {
        hint: "Confirm that the file is a valid ELF executable or Core Dump.",
        details: {
          filePath,
          exitCode: result.exitCode,
          stderr: result.stderr.slice(-2000),
        },
      },
    );
  }

  return result.stdout;
}

async function inspectElf(
  pathValue: string,
  label: "Core" | "Executable",
  readelf: string,
  timeoutMs: number,
): Promise<ElfFileMetadata> {
  const { path, fileStat } = await resolveRegularFile(pathValue, label);
  const header = await runReadElf(readelf, ["-h", path], timeoutMs, path);
  const elfClass = parseField(header, "Class");
  const dataEncoding = parseField(header, "Data");
  const type = parseField(header, "Type");
  const machine = parseField(header, "Machine");

  if (!elfClass || !dataEncoding || !type || !machine) {
    throw new CliError(
      label === "Core" ? "CORE_INVALID" : "EXECUTABLE_INVALID",
      `${label} file does not contain a complete ELF header.`,
      {
        hint: `Provide a valid ELF ${label.toLowerCase()} file for the target platform.`,
        details: { path },
        exitCode: 2,
      },
    );
  }

  if (label === "Core" && !/^CORE\\b/i.test(type)) {
    throw new CliError(
      "CORE_INVALID",
      "The supplied file is not an ELF Core Dump.",
      {
        hint: "Provide a Linux ELF Core Dump generated from the target process.",
        details: { path, type },
        exitCode: 2,
      },
    );
  }

  if (label === "Executable" && !/^(EXEC|DYN)\\b/i.test(type)) {
    throw new CliError(
      "EXECUTABLE_INVALID",
      "The supplied ELF file is not an executable or position-independent executable.",
      {
        hint: "Provide the executable that produced the Core Dump, not an object file or shared library.",
        details: { path, type },
        exitCode: 2,
      },
    );
  }

  let buildId: string | undefined;
  let embeddedDebugInfo: boolean | undefined;
  if (label === "Executable") {
    const [notes, sections] = await Promise.all([
      runReadElf(readelf, ["-n", path], timeoutMs, path),
      runReadElf(readelf, ["-S", path], timeoutMs, path),
    ]);
    buildId = parseBuildId(notes);
    embeddedDebugInfo = /\\.(?:zdebug_info|debug_info)(?:\\s|$)/i.test(sections);
  }

  return {
    path,
    size: fileStat.size,
    mtimeMs: fileStat.mtimeMs,
    device: Number(fileStat.dev),
    inode: Number(fileStat.ino),
    elfClass,
    dataEncoding,
    type,
    machine,
    ...(buildId ? { buildId } : {}),
    ...(embeddedDebugInfo !== undefined ? { embeddedDebugInfo } : {}),
  };
}

export async function inspectCoreInputs(
  corePath: string,
  executablePath: string,
  options: ReadElfOptions = {},
): Promise<CoreInputInspection> {
  const readelf = options.executable ?? "readelf";
  const timeoutMs = options.timeoutMs ?? 20_000;
  const [core, executable] = await Promise.all([
    inspectElf(corePath, "Core", readelf, timeoutMs),
    inspectElf(executablePath, "Executable", readelf, timeoutMs),
  ]);

  const compatible =
    core.elfClass === executable.elfClass &&
    core.dataEncoding === executable.dataEncoding &&
    normalizeMachine(core.machine) === normalizeMachine(executable.machine);

  if (!compatible) {
    throw new CliError(
      "CORE_ELF_ARCH_MISMATCH",
      "The Core Dump and executable have different ELF architectures.",
      {
        hint: "Use the executable built for the same target architecture as the Core Dump.",
        details: {
          core: {
            elfClass: core.elfClass,
            dataEncoding: core.dataEncoding,
            machine: core.machine,
          },
          executable: {
            elfClass: executable.elfClass,
            dataEncoding: executable.dataEncoding,
            machine: executable.machine,
          },
        },
        exitCode: 2,
      },
    );
  }

  const warnings: string[] = [];
  if (!executable.buildId) {
    warnings.push("The executable does not expose a GNU Build ID; symbol-file identity cannot be checked by Build ID.");
  }
  if (executable.embeddedDebugInfo === false) {
    warnings.push("No embedded DWARF .debug_info section was detected; GDB may still find separate debug files through its configured debug-file search paths.");
  }
  warnings.push("The executable Build ID does not by itself prove that this executable produced the supplied Core Dump.");

  return {
    core,
    executable,
    architecture: {
      elfClass: core.elfClass,
      dataEncoding: core.dataEncoding,
      machine: core.machine,
    },
    compatible: true,
    warnings,
  };
}

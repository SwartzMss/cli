import { CliError } from "../../utils/errors.js";
import { runCommand } from "../../utils/process/run-command.js";

export interface ToolInfo {
  readonly name: string;
  readonly executable: string;
  readonly available: boolean;
  readonly version?: string;
  readonly error?: string;
}

async function inspectTool(
  name: string,
  executable: string,
): Promise<ToolInfo> {
  try {
    const result = await runCommand(executable, ["--version"], {
      timeoutMs: 5000,
      maxBufferBytes: 128 * 1024,
    });
    if (result.exitCode !== 0) {
      return {
        name,
        executable,
        available: false,
        error: result.stderr.trim().slice(0, 500) || `Exit code ${result.exitCode}`,
      };
    }

    const output = result.stdout || result.stderr;
    const version = output.split(/\r?\n/, 1)[0]?.trim();
    return {
      name,
      executable,
      available: true,
      ...(version ? { version } : {}),
    };
  } catch (error) {
    return {
      name,
      executable,
      available: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function inspectDebugToolchain(options: {
  readonly gdb?: string;
  readonly readelf?: string;
} = {}) {
  const gdb = await inspectTool("gdb", options.gdb ?? "gdb");
  const readelf = await inspectTool("readelf", options.readelf ?? "readelf");

  return {
    platform: process.platform,
    architecture: process.arch,
    supportedHost: process.platform === "linux",
    ready: process.platform === "linux" && gdb.available && readelf.available,
    tools: { gdb, readelf },
  };
}

export async function requireGdbVersion(executable: string): Promise<string> {
  const tool = await inspectTool("gdb", executable);
  if (!tool.available) {
    throw new CliError(
      "GDB_NOT_FOUND",
      "The configured GDB executable is not available.",
      {
        hint: "Install GDB or provide its path with --gdb.",
        details: { executable, error: tool.error },
      },
    );
  }
  return tool.version ?? "GDB (version unavailable)";
}

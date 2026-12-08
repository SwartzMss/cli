import { execFile, type ExecFileException } from "node:child_process";

export interface RunCommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  maxBufferBytes?: number;
}

export interface ProcessResult {
  command: string;
  args: string[];
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

/**
 * Run an executable without a shell.
 *
 * Passing the executable and arguments separately avoids shell interpolation
 * and makes quoting behavior predictable across Windows and POSIX systems.
 * A non-zero process exit is returned as data; spawn failures are rejected.
 */
export function runCommand(
  command: string,
  args: readonly string[] = [],
  options: RunCommandOptions = {},
): Promise<ProcessResult> {
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    execFile(
      command,
      [...args],
      {
        ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
        ...(options.env !== undefined ? { env: options.env } : {}),
        ...(options.timeoutMs !== undefined
          ? { timeout: options.timeoutMs }
          : {}),
        maxBuffer: options.maxBufferBytes ?? 10 * 1024 * 1024,
        encoding: "utf8",
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const resultBase = {
          command,
          args: [...args],
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
          durationMs: Date.now() - startedAt,
        };

        if (!error) {
          resolve({
            ...resultBase,
            exitCode: 0,
            signal: null,
            timedOut: false,
          });
          return;
        }

        const processError = error as ExecFileException;
        const exitCode =
          typeof processError.code === "number" ? processError.code : null;
        const wasKilled = Boolean(processError.killed);
        const timedOut = Boolean(options.timeoutMs && wasKilled);

        // Ordinary non-zero exits and configured timeouts are returned as
        // results. Spawn failures and output-buffer errors remain exceptions.
        if (exitCode !== null || timedOut) {
          resolve({
            ...resultBase,
            exitCode,
            signal: processError.signal ?? null,
            timedOut,
          });
          return;
        }

        reject(error);
      },
    );
  });
}

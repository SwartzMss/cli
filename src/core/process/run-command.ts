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
        cwd: options.cwd,
        env: options.env,
        timeout: options.timeoutMs,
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

        // execFile reports a numeric code for ordinary non-zero exits.
        // A killed process with a configured timeout is reported as timed out.
        if (exitCode !== null || wasKilled) {
          resolve({
            ...resultBase,
            exitCode,
            signal: processError.signal ?? null,
            timedOut: Boolean(options.timeoutMs && wasKilled),
          });
          return;
        }

        reject(error);
      },
    );
  });
}

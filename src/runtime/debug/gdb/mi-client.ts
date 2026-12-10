import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { CliError } from "../../../utils/errors.js";
import { parseMiRecord, type MiRecord } from "./mi-parser.js";

export interface GdbMiClientOptions {
  readonly executable: string;
  readonly timeoutMs: number;
  readonly maxOutputBytes?: number;
}

interface PendingCommand {
  readonly command: string;
  readonly resolve: (record: MiRecord) => void;
  readonly reject: (error: Error) => void;
  readonly timer: NodeJS.Timeout;
}

export class GdbMiCommandError extends Error {
  readonly command: string;
  readonly gdbMessage: string;

  constructor(command: string, gdbMessage: string) {
    super(`GDB rejected MI command ${command}: ${gdbMessage}`);
    this.name = "GdbMiCommandError";
    this.command = command;
    this.gdbMessage = gdbMessage;
  }
}

export class GdbMiClient {
  private child: ChildProcessWithoutNullStreams | undefined;
  private readonly pending = new Map<number, PendingCommand>();
  private readonly asyncRecords: MiRecord[] = [];
  private readonly streamRecords: MiRecord[] = [];
  private stdoutBuffer = "";
  private stderrTail = "";
  private outputBytes = 0;
  private nextToken = 1;
  private closed = false;
  private processError: Error | undefined;
  private closePromise: Promise<void> | undefined;
  private resolveClose: (() => void) | undefined;
  private readonly timeoutMs: number;
  private readonly maxOutputBytes: number;

  constructor(private readonly options: GdbMiClientOptions) {
    this.timeoutMs = options.timeoutMs;
    this.maxOutputBytes = options.maxOutputBytes ?? 5 * 1024 * 1024;
  }

  get notifications(): readonly MiRecord[] {
    return this.asyncRecords;
  }

  get streams(): readonly MiRecord[] {
    return this.streamRecords;
  }

  get stderr(): string {
    return this.stderrTail;
  }

  async start(): Promise<void> {
    if (this.child) throw new Error("GDB/MI client has already been started.");

    const child = spawn(
      this.options.executable,
      ["--nx", "--quiet", "--interpreter=mi2"],
      {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        env: {
          ...process.env,
          LC_ALL: "C",
          LANG: "C",
          DEBUGINFOD_URLS: "",
        },
      },
    );

    this.child = child;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => this.handleStdout(chunk));
    child.stderr.on("data", (chunk: string) => this.handleStderr(chunk));
    child.on("error", (error) => {
      this.processError = error;
      this.rejectPending(
        new CliError(
          "GDB_EXECUTION_FAILED",
          "The GDB process could not be started.",
          {
            hint: "Check that the configured GDB executable exists and is executable.",
            details: { cause: error.message },
          },
        ),
      );
    });
    child.on("close", (code, signal) => {
      this.closed = true;
      const reason = this.processError ??
        new CliError(
          "GDB_EXECUTION_FAILED",
          "The GDB process exited before the requested operation completed.",
          {
            hint: "Check the GDB executable, Core file, symbols and diagnostic output.",
            details: {
              exitCode: code,
              signal,
              stderr: this.stderrTail.slice(-2000),
            },
          },
        );
      this.rejectPending(reason);
      this.resolveClose?.();
    });

    await new Promise<void>((resolve, reject) => {
      const onSpawn = () => {
        child.off("error", onError);
        resolve();
      };
      const onError = (error: Error) => {
        child.off("spawn", onSpawn);
        reject(error);
      };
      child.once("spawn", onSpawn);
      child.once("error", onError);
    });
  }

  async command(command: string, timeoutMs = this.timeoutMs): Promise<MiRecord> {
    const child = this.child;
    if (!child || this.closed) {
      throw new CliError(
        "GDB_EXECUTION_FAILED",
        "The GDB process is not running.",
        { hint: "Retry the analysis command to start a new GDB process." },
      );
    }

    const token = this.nextToken++;
    return new Promise<MiRecord>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(token);
        const error = new CliError(
          "GDB_TIMEOUT",
          "GDB did not complete the requested operation before the timeout.",
          {
            hint: "Increase --gdb-timeout or inspect a smaller part of the Core.",
            retryable: true,
            details: { command, timeoutMs },
          },
        );
        reject(error);
        child.kill("SIGKILL");
      }, timeoutMs);

      this.pending.set(token, { command, resolve, reject, timer });
      child.stdin.write(`${token}${command}\n`, (error) => {
        if (!error) return;
        const pending = this.pending.get(token);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pending.delete(token);
        reject(
          new CliError(
            "GDB_EXECUTION_FAILED",
            "Failed to send a command to the GDB process.",
            {
              hint: "Retry the analysis. If the problem persists, check GDB and process limits.",
              details: { command, cause: error.message },
            },
          ),
        );
      });
    });
  }

  async close(): Promise<void> {
    const child = this.child;
    if (!child || this.closed) return;

    this.closePromise ??= new Promise<void>((resolve) => {
      this.resolveClose = resolve;
    });

    try {
      await this.command("-gdb-exit", Math.min(this.timeoutMs, 2000));
    } catch {
      // The process may already have exited or may not accept a graceful exit.
    }

    if (!this.closed) {
      await Promise.race([
        this.closePromise,
        new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            child.kill("SIGKILL");
            resolve();
          }, 2000);
          timer.unref();
        }),
      ]);
    }
  }

  private handleStdout(chunk: string): void {
    this.outputBytes += Buffer.byteLength(chunk);
    if (this.outputBytes > this.maxOutputBytes) {
      this.rejectPending(
        new CliError(
          "GDB_OUTPUT_LIMIT",
          "GDB produced more output than the configured safety limit.",
          {
            hint: "Narrow the requested analysis or increase the internal output limit.",
            details: { maxOutputBytes: this.maxOutputBytes },
          },
        ),
      );
      this.child?.kill("SIGKILL");
      return;
    }

    this.stdoutBuffer += chunk;
    while (true) {
      const newline = this.stdoutBuffer.indexOf("\n");
      if (newline < 0) break;
      const line = this.stdoutBuffer.slice(0, newline).replace(/\r$/, "");
      this.stdoutBuffer = this.stdoutBuffer.slice(newline + 1);
      this.handleLine(line);
    }
  }

  private handleStderr(chunk: string): void {
    this.outputBytes += Buffer.byteLength(chunk);
    this.stderrTail = (this.stderrTail + chunk).slice(-8000);
    if (this.outputBytes > this.maxOutputBytes) {
      this.rejectPending(
        new CliError(
          "GDB_OUTPUT_LIMIT",
          "GDB produced more output than the configured safety limit.",
          {
            hint: "Narrow the requested analysis or increase the internal output limit.",
            details: { maxOutputBytes: this.maxOutputBytes },
          },
        ),
      );
      this.child?.kill("SIGKILL");
    }
  }

  private handleLine(line: string): void {
    if (!line) return;

    let record: MiRecord | null;
    try {
      record = parseMiRecord(line);
    } catch (error) {
      this.rejectPending(
        new CliError(
          "GDB_MI_PROTOCOL_ERROR",
          "GDB returned a record that could not be parsed.",
          {
            hint: "Check the installed GDB version and retain the diagnostic log.",
            details: {
              line: line.slice(0, 1000),
              cause: error instanceof Error ? error.message : String(error),
            },
          },
        ),
      );
      this.child?.kill("SIGKILL");
      return;
    }

    if (!record) return;

    if (record.kind === "result" && record.token !== undefined) {
      const pending = this.pending.get(record.token);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(record.token);

      if (record.recordClass === "error") {
        const message = record.results?.msg;
        pending.reject(
          new GdbMiCommandError(
            pending.command,
            typeof message === "string" ? message : "Unknown GDB/MI error.",
          ),
        );
      } else {
        pending.resolve(record);
      }
      return;
    }

    if (record.kind === "exec" || record.kind === "status" || record.kind === "notify") {
      this.asyncRecords.push(record);
    } else if (record.kind === "console" || record.kind === "target" || record.kind === "log") {
      this.streamRecords.push(record);
    }
  }

  private rejectPending(error: Error): void {
    for (const [token, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(token);
    }
  }
}

export async function withGdbMi<T>(
  options: GdbMiClientOptions,
  operation: (client: GdbMiClient) => Promise<T>,
): Promise<T> {
  const client = new GdbMiClient(options);
  await client.start();

  try {
    return await operation(client);
  } finally {
    await client.close();
  }
}

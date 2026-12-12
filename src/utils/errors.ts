export interface CliErrorPayload {
  code: string;
  message: string;
  hint?: string;
  authCommand?: string;
  retryable?: boolean;
  details?: unknown;
}

export interface CliErrorOptions {
  exitCode?: number;
  hint?: string;
  authCommand?: string;
  retryable?: boolean;
  details?: unknown;
}

export class CliError extends Error {
  readonly code: string;
  readonly exitCode: number;
  readonly hint: string | undefined;
  readonly authCommand: string | undefined;
  readonly retryable: boolean | undefined;
  readonly details: unknown;

  constructor(code: string, message: string, options: CliErrorOptions = {}) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.exitCode = options.exitCode ?? 1;
    this.hint = options.hint;
    this.authCommand = options.authCommand;
    this.retryable = options.retryable;
    this.details = options.details;
  }

  toPayload(): CliErrorPayload {
    return {
      code: this.code,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
      ...(this.authCommand ? { authCommand: this.authCommand } : {}),
      ...(this.retryable !== undefined ? { retryable: this.retryable } : {}),
      ...(this.details !== undefined ? { details: this.details } : {}),
    };
  }
}

export function toCliError(error: unknown): CliError {
  if (error instanceof CliError) return error;

  if (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code.startsWith("commander.")
  ) {
    const message =
      "message" in error ? String(error.message) : "Invalid command.";
    const exitCode =
      "exitCode" in error && typeof error.exitCode === "number"
        ? error.exitCode
        : 2;

    return new CliError("INVALID_ARGUMENTS", message, {
      hint: "Run engineer-cli --help to inspect available commands and global options.",
      exitCode,
    });
  }

  if (error instanceof Error) {
    return new CliError("INTERNAL_ERROR", error.message, {
      hint: "Retry the command. If the problem persists, inspect the diagnostic output.",
    });
  }

  return new CliError("INTERNAL_ERROR", String(error), {
    hint: "Retry the command and inspect the diagnostic output.",
  });
}

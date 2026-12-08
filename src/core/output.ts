import { asCliError } from "./errors.js";

export type OutputFormat = "json" | "text";

export interface SuccessEnvelope<T> {
  ok: true;
  data: T;
}

export interface ErrorEnvelope {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export function parseOutputFormat(value: unknown): OutputFormat {
  return value === "text" ? "text" : "json";
}

export function formatSuccess<T>(
  data: T,
  format: OutputFormat = "json",
): string {
  if (format === "json") {
    const envelope: SuccessEnvelope<T> = { ok: true, data };
    return JSON.stringify(envelope, null, 2);
  }

  if (typeof data === "string") {
    return data;
  }

  if (data === null || typeof data !== "object") {
    return String(data);
  }

  return Object.entries(data as Record<string, unknown>)
    .map(([key, value]) => {
      const rendered =
        value !== null && typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
      return `${key}: ${rendered}`;
    })
    .join("\n");
}

export function formatFailure(
  error: unknown,
  format: OutputFormat = "json",
): string {
  const cliError = asCliError(error);

  if (format === "json") {
    const errorPayload: ErrorEnvelope["error"] = {
      code: cliError.code,
      message: cliError.message,
    };

    if (cliError.details !== undefined) {
      errorPayload.details = cliError.details;
    }

    const envelope: ErrorEnvelope = {
      ok: false,
      error: errorPayload,
    };

    return JSON.stringify(envelope, null, 2);
  }

  return `Error [${cliError.code}]: ${cliError.message}`;
}

export function writeSuccess<T>(
  data: T,
  format: OutputFormat = "json",
): void {
  process.stdout.write(`${formatSuccess(data, format)}\n`);
}

export function writeFailure(
  error: unknown,
  format: OutputFormat = "json",
): void {
  process.stderr.write(`${formatFailure(error, format)}\n`);
}

import { toCliError } from "../utils/errors.js";
import type { CliContext } from "../cli/context.js";
import { formatJsonEnvelope } from "./json.js";
import { formatTextError, formatTextSuccess } from "./text.js";
import type { ResultEnvelope } from "./types.js";

function resultContext(context: CliContext) {
  return {
    requestId: context.requestId,
    command: context.command,
    mode: context.outputMode,
  };
}

export function createSuccessEnvelope<T>(
  data: T,
  context: CliContext,
  status: "success" | "preview" = "success",
): ResultEnvelope<T> {
  return {
    status,
    data,
    error: null,
    context: resultContext(context),
  };
}

export function createErrorEnvelope(
  error: unknown,
  context: CliContext,
): ResultEnvelope<never> {
  const normalized = toCliError(error);
  return {
    status: "error",
    data: null,
    error: normalized.toPayload(),
    context: resultContext(context),
  };
}

export function presentSuccess<T>(
  data: T,
  context: CliContext,
  status: "success" | "preview" = "success",
): void {
  const envelope = createSuccessEnvelope(data, context, status);

  if (context.outputMode === "json") {
    process.stdout.write(`${formatJsonEnvelope(envelope)}\n`);
    return;
  }

  process.stdout.write(`${formatTextSuccess(data, status)}\n`);
}

export function presentError(error: unknown, context: CliContext): void {
  const envelope = createErrorEnvelope(error, context);

  if (context.outputMode === "json") {
    // Errors use the same stdout envelope as successful results.
    process.stdout.write(`${formatJsonEnvelope(envelope)}\n`);
    return;
  }

  process.stderr.write(`${formatTextError(envelope.error!)}\n`);
}

export function writeProgress(
  message: string,
  context: CliContext,
  details?: Record<string, unknown>,
): void {
  if (context.outputMode === "json") {
    process.stderr.write(
      `${JSON.stringify({
        event: "progress",
        message,
        ...(details ? { details } : {}),
        context: {
          requestId: context.requestId,
          command: context.command,
        },
      })}\n`,
    );
    return;
  }

  process.stderr.write(`[progress] ${message}\n`);
}

export { formatJsonEnvelope } from "./json.js";
export { formatTextError, formatTextSuccess } from "./text.js";
export type { ResultEnvelope, ResultContext } from "./types.js";

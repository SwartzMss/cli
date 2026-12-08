import type { Command } from "commander";
import { presentError, presentSuccess } from "../../presenters/index.js";
import { toCliError } from "../../utils/errors.js";
import {
  executeWrite,
  type WriteOperation,
} from "../../utils/safety/write.js";
import type { CliContext } from "../context.js";
import { getCliContext } from "../context-store.js";
import { getCommandMetadata } from "./metadata.js";

function isWriteExecution(value: unknown): value is {
  kind: "write-execution";
  status: "preview" | "success";
  data: unknown;
} {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.kind === "write-execution" &&
    (candidate.status === "preview" || candidate.status === "success") &&
    "data" in candidate
  );
}

function attachAction<TArgs extends readonly unknown[]>(
  command: Command,
  handler: (context: CliContext, ...args: TArgs) => Promise<unknown>,
): void {
  command.action(async (...args: unknown[]) => {
    const actionCommand = args.at(-1) as Command;
    const context = getCliContext(actionCommand);
    const actionArgs = args.slice(0, -1) as unknown as TArgs;

    try {
      const result = await handler(context, ...actionArgs);
      if (isWriteExecution(result)) {
        presentSuccess(result.data, context, result.status);
      } else {
        presentSuccess(result, context);
      }
    } catch (error) {
      presentError(error, context);
      process.exitCode = toCliError(error).exitCode;
    }
  });
}

export function attachCommandAction<TArgs extends readonly unknown[]>(
  command: Command,
  handler: (context: CliContext, ...args: TArgs) => Promise<unknown>,
): void {
  const metadata = getCommandMetadata(command);
  if (metadata.access !== "read") {
    throw new Error(
      "Write command " + metadata.name + " must use attachWriteCommandAction.",
    );
  }

  attachAction(command, handler);
}

/**
 * Write handlers return a preview/commit pair. The shared wrapper reads the
 * command's declared policy and decides whether commit is allowed.
 */
export function attachWriteCommandAction<TPreview, TResult>(
  command: Command,
  handler: (context: CliContext) => Promise<WriteOperation<TPreview, TResult>>,
): void {
  const metadata = getCommandMetadata(command);
  if (metadata.access !== "write") {
    throw new Error(
      'Command ' + metadata.name + ' must declare access: "write".',
    );
  }

  attachAction(command, async (context) => {
    const operation = await handler(context);
    return executeWrite(
      context,
      operation,
      metadata.writePolicy ?? "confirm",
    );
  });
}

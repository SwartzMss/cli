import type { Command } from "commander";
import { presentError, presentSuccess } from "../../presenters/index.js";
import { toCliError } from "../../utils/errors.js";
import type { CliContext } from "../context.js";
import { getCliContext } from "../context-store.js";

export interface WriteExecution<T = unknown> {
  readonly status: "preview" | "success";
  readonly data: T;
}

function isWriteExecution(value: unknown): value is WriteExecution {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.status === "preview" || candidate.status === "success") &&
    "data" in candidate
  );
}

export function attachCommandAction(
  command: Command,
  handler: (context: CliContext) => Promise<unknown>,
): void {
  command.action(async (...args: unknown[]) => {
    const actionCommand = args.at(-1) as Command;
    const context = getCliContext(actionCommand);

    try {
      const result = await handler(context);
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

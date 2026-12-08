import { CliError } from "../errors.js";
import type { CliContext } from "../../cli/context.js";

export interface WriteExecution<TPreview, TResult> {
  readonly kind: "write-execution";
  readonly status: "preview" | "success";
  readonly data: TPreview | TResult;
}

export interface WriteOperation<TPreview, TResult> {
  preview(): Promise<TPreview>;
  commit(): Promise<TResult>;
}

/**
 * Writes are preview-only by default. A commit requires --yes;
 * --dry-run always wins. A deny policy cannot be bypassed with --yes.
 */
export async function executeWrite<TPreview, TResult>(
  context: CliContext,
  operation: WriteOperation<TPreview, TResult>,
  policy: "confirm" | "deny" = "confirm",
): Promise<WriteExecution<TPreview, TResult>> {
  if (policy === "deny") {
    throw new CliError(
      "SAFETY_POLICY_DENIED",
      "This write operation is blocked by the active safety policy.",
      {
        hint: "The operation cannot be enabled with --yes. Review the safety policy.",
        exitCode: 3,
      },
    );
  }

  if (context.dryRun || !context.yes) {
    return {
      kind: "write-execution",
      status: "preview",
      data: await operation.preview(),
    };
  }

  return {
    kind: "write-execution",
    status: "success",
    data: await operation.commit(),
  };
}

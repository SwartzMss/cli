import { randomUUID } from "node:crypto";
import { CliError } from "../utils/errors.js";

export type OutputMode = "json" | "text";

export interface CliContext {
  readonly requestId: string;
  readonly command: string;
  readonly outputMode: OutputMode;
  readonly yes: boolean;
  readonly dryRun: boolean;
  readonly timeoutMs: number;
}

export type CliOptions = Record<string, unknown>;

export function createCliContext(
  options: CliOptions,
  command: string,
): CliContext {
  const timeoutValue = Number(options.timeout ?? 20_000);
  // Node's timers use a signed 32-bit interval.
  if (!Number.isSafeInteger(timeoutValue) || timeoutValue < 1 || timeoutValue > 2_147_483_647) {
    throw new CliError("INVALID_ARGUMENTS", "--timeout must be an integer from 1 to 2147483647 milliseconds.", {
      hint: "Use --timeout with a positive integer such as 20000.",
      exitCode: 2,
    });
  }

  return {
    requestId: randomUUID(),
    command,
    outputMode: options.json === true ? "json" : "text",
    yes: options.yes === true,
    dryRun: options.dryRun === true,
    timeoutMs: timeoutValue,
  };
}

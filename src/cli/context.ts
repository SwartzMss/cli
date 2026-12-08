import { randomUUID } from "node:crypto";

export type OutputMode = "json" | "text";

export interface CliContext {
  readonly requestId: string;
  readonly command: string;
  readonly outputMode: OutputMode;
  readonly yes: boolean;
  readonly dryRun: boolean;
  readonly verbose: boolean;
  readonly timeoutMs: number;
}

export type CliOptions = Record<string, unknown>;

export function createCliContext(
  options: CliOptions,
  command: string,
): CliContext {
  const timeoutValue = Number(options.timeout ?? 20_000);
  const timeoutMs =
    Number.isFinite(timeoutValue) && timeoutValue > 0
      ? Math.floor(timeoutValue)
      : 20_000;

  return {
    requestId: randomUUID(),
    command,
    outputMode: options.json === true ? "json" : "text",
    yes: options.yes === true,
    dryRun: options.dryRun === true,
    verbose: options.verbose === true,
    timeoutMs,
  };
}

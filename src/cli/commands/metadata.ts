import type { Command } from "commander";
import { CliError } from "../../utils/errors.js";

export type CommandAccess = "read" | "local" | "write";
export type WritePolicy = "confirm" | "deny";

export interface CommandMetadata {
  readonly name: string;
  readonly access: CommandAccess;
  readonly requiredEnv?: readonly string[];
  readonly writePolicy?: WritePolicy;
}

const metadata = new WeakMap<Command, CommandMetadata>();

export function setCommandMetadata(
  command: Command,
  value: CommandMetadata,
): void {
  metadata.set(command, value);
}

export function getCommandMetadata(command: Command): CommandMetadata {
  const value = metadata.get(command);
  if (!value) {
    throw new CliError(
      "COMMAND_METADATA_REQUIRED",
      `Command "${command.name()}" does not declare its access type.`,
      {
        hint: 'Declare command metadata with access: "read", "local", or "write" before attaching its action.',
        exitCode: 2,
      },
    );
  }

  return value;
}

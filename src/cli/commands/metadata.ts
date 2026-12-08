import type { Command } from "commander";

export type CommandAccess = "read" | "write";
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
  return (
    metadata.get(command) ?? {
      name: command.name(),
      access: "read",
    }
  );
}

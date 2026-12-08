import type { Command } from "commander";
import type { CliContext } from "./context.js";

const contexts = new WeakMap<Command, CliContext>();

export function setCliContext(command: Command, context: CliContext): void {
  contexts.set(command, context);
}

export function getCliContext(command: Command): CliContext {
  const context = contexts.get(command);
  if (!context) {
    throw new Error("CLI context was not initialized by the root hook.");
  }
  return context;
}

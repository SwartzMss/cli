import type { Command } from "commander";
import { attachCommandAction } from "./execute.js";
import { setCommandMetadata } from "./metadata.js";

export function registerCommands(program: Command): void {
  const system = program
    .command("system")
    .description("Inspect the local CLI runtime.");

  const status = system
    .command("status")
    .description("Show CLI runtime and environment status.");

  setCommandMetadata(status, {
    name: "system status",
    access: "read",
  });

  attachCommandAction(status, async (context) => {
    // The selected command handler is loaded only after the command is invoked.
    const handler = await import("../handlers/system/status.js");
    return handler.handleStatus(context);
  });
}

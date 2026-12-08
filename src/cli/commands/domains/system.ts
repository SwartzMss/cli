import type { Command } from "commander";
import { attachCommandAction } from "../execute.js";
import { setCommandMetadata } from "../metadata.js";

export function registerDomain(program: Command): void {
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
    // Load the selected handler only after this leaf command is invoked.
    const handler = await import("../../handlers/system/status.js");
    return handler.handleStatus(context);
  });
}

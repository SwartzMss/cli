import type { Command } from "commander";
import { attachCommandAction, attachWriteCommandAction } from "../execute.js";
import { setCommandMetadata } from "../metadata.js";

export function registerDomain(program: Command): void {
  const system = program
    .command("system")
    .description("Inspect or update the local CLI runtime.");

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

  const update = system
    .command("update")
    .description("Check for and install a newer global npm version of engineer-cli.");

  setCommandMetadata(update, {
    name: "system update",
    access: "write",
    writePolicy: "confirm",
  });

  attachWriteCommandAction(update, async (context) => {
    const handler = await import("../../handlers/system/update.js");
    return handler.handleUpdate(context);
  });
}

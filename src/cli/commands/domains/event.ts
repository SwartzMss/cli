import type { Command } from "commander";
import { attachCommandAction } from "../execute.js";
import { setCommandMetadata } from "../metadata.js";

export function registerDomain(program: Command): void {
  const event = program
    .command("event")
    .description("Capture and inspect local Agent events.");

  const ingest = event
    .command("ingest")
    .description("Ingest a Hook JSON payload from stdin.")
    .requiredOption(
      "--source <source>",
      "Event source (currently: trae-hook).",
    );

  setCommandMetadata(ingest, {
    name: "event ingest",
    access: "local",
  });

  attachCommandAction(ingest, async (_context, options: { source: string }) => {
    const handler = await import("../../handlers/event/ingest.js");
    return handler.handleIngest(options.source);
  });

  const list = event
    .command("list")
    .description("List locally stored Agent notification events.")
    .option("--limit <count>", "Maximum number of events to return (1-100).", "20");

  setCommandMetadata(list, {
    name: "event list",
    access: "read",
  });

  attachCommandAction(list, async () => {
    const handler = await import("../../handlers/event/list.js");
    return handler.handleList(String(list.opts().limit));
  });
}

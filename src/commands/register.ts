import type { Command } from "commander";
import { parseOutputFormat, writeSuccess } from "../core/output.js";

export function registerCommands(program: Command): void {
  program
    .command("info")
    .description("Show CLI and Node.js runtime information")
    .action(() => {
      writeSuccess(
        {
          name: program.name(),
          version: program.version(),
          node: process.version,
          platform: process.platform,
          architecture: process.arch,
        },
        parseOutputFormat(program.opts().format),
      );
    });
}

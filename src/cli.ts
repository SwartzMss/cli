#!/usr/bin/env node

import { createRequire } from "node:module";
import { Command, Option } from "commander";
import { registerCommands } from "./commands/register.js";
import { CliError } from "./core/errors.js";
import { parseOutputFormat, writeFailure } from "./core/output.js";

const require = createRequire(import.meta.url);
const packageInfo = require("../package.json") as {
  version: string;
  description?: string;
};

const program = new Command();

program
  .name("swartz")
  .description(packageInfo.description ?? "Developer CLI")
  .version(packageInfo.version)
  .addOption(
    new Option("--format <format>", "Output format")
      .choices(["json", "text"])
      .default("json"),
  )
  .showHelpAfterError();

registerCommands(program);

program.parseAsync(process.argv).catch((error: unknown) => {
  const format = parseOutputFormat(program.opts().format);
  writeFailure(error, format);
  process.exitCode = error instanceof CliError ? error.exitCode : 1;
});

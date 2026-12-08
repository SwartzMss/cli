import { createRequire } from "node:module";
import { Command } from "commander";
import { createCliContext } from "./context.js";
import { setCliContext } from "./context-store.js";
import { getCommandMetadata } from "./commands/metadata.js";
import {
  registerDomainHelp,
  registerSelectedDomain,
} from "./commands/register.js";
import { runRootHooks } from "./hooks/root.js";
import { presentError } from "../presenters/index.js";
import { toCliError } from "../utils/errors.js";
import { assertSupportedRuntime } from "../utils/runtime.js";

const require = createRequire(import.meta.url);
const packageInfo = require("../../package.json") as {
  version: string;
  description?: string;
};

const GLOBAL_FLAGS = new Set([
  "--json",
  "--text",
  "--yes",
  "--dry-run",
  "--verbose",
]);
const GLOBAL_VALUE_OPTIONS = new Set(["--timeout"]);

function isHelpOrVersionExit(error: unknown): boolean {
  if (error === null || typeof error !== "object" || !("code" in error)) {
    return false;
  }

  return (
    error.code === "commander.helpDisplayed" ||
    error.code === "commander.version"
  );
}

function resolveSelectedDomain(argv: readonly string[]): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) continue;

    if (GLOBAL_FLAGS.has(argument)) continue;

    if (GLOBAL_VALUE_OPTIONS.has(argument)) {
      index += 1;
      continue;
    }

    if (argument.startsWith("--timeout=")) continue;
    if (argument.startsWith("-")) continue;

    return argument;
  }

  return undefined;
}

function inferCommand(argv: readonly string[]): string {
  return argv
    .filter((part) => !part.startsWith("-"))
    .slice(0, 2)
    .join(" ") || "startup";
}

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
): Promise<void> {
  const program = new Command();
  let activeContext = createCliContext({}, inferCommand(argv));

  try {
    assertSupportedRuntime();

    program
      .name("swartz")
      .description(packageInfo.description ?? "Developer CLI")
      .version(packageInfo.version)
      .option("--json", "Emit one-line JSON for scripts and AI Agents.")
      .option("--text", "Emit human-readable text (the default).")
      .option("--yes", "Explicitly confirm write operations.")
      .option("--dry-run", "Preview write operations without committing.")
      .option("--timeout <milliseconds>", "HTTP request timeout.", "20000")
      .option("--verbose", "Include additional diagnostic information.")
      .exitOverride();

    const selectedDomain = resolveSelectedDomain(argv);
    if (selectedDomain) {
      await registerSelectedDomain(program, selectedDomain);
    } else {
      registerDomainHelp(program);
    }

    program.hook("preAction", async (_rootCommand, actionCommand) => {
      const metadata = getCommandMetadata(actionCommand);
      activeContext = createCliContext(
        program.opts() as Record<string, unknown>,
        metadata.name,
      );
      setCliContext(actionCommand, activeContext);
      await runRootHooks(activeContext, metadata, {
        json: program.opts().json === true,
        text: program.opts().text === true,
      });
    });

    await program.parseAsync([...argv], { from: "user" });
  } catch (error) {
    if (isHelpOrVersionExit(error)) return;

    const errorContext = createCliContext(
      program.opts() as Record<string, unknown>,
      activeContext.command,
    );
    presentError(error, errorContext);
    process.exitCode = toCliError(error).exitCode;
  }
}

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

interface GlobalOptionDefinition {
  readonly flags: string;
  readonly description: string;
  readonly takesValue: boolean;
  readonly defaultValue?: string;
}

const GLOBAL_OPTIONS: readonly GlobalOptionDefinition[] = [
  {
    flags: "--json",
    description: "Emit one-line JSON for scripts and AI Agents.",
    takesValue: false,
  },
  {
    flags: "--text",
    description: "Emit human-readable text (the default).",
    takesValue: false,
  },
  {
    flags: "--yes",
    description: "Explicitly confirm write operations.",
    takesValue: false,
  },
  {
    flags: "--dry-run",
    description: "Preview write operations without committing.",
    takesValue: false,
  },
  {
    flags: "--timeout <milliseconds>",
    description: "HTTP request timeout.",
    takesValue: true,
    defaultValue: "20000",
  },
];

const GLOBAL_OPTION_LOOKUP = new Map(
  GLOBAL_OPTIONS.map((option) => [
    option.flags.split(/[ <]/, 1)[0]!,
    option.takesValue,
  ]),
);

function registerGlobalOptions(program: Command): void {
  for (const option of GLOBAL_OPTIONS) {
    if (option.defaultValue !== undefined) {
      program.option(option.flags, option.description, option.defaultValue);
    } else {
      program.option(option.flags, option.description);
    }
  }
}

function isHelpOrVersionExit(error: unknown): boolean {
  if (error === null || typeof error !== "object" || !("code" in error)) {
    return false;
  }

  return (
    error.code === "commander.helpDisplayed" ||
    error.code === "commander.version"
  );
}

function getLeadingCommandWords(argv: readonly string[]): string[] {
  const words: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) continue;

    const optionName = argument.split("=", 1)[0]!;
    const takesValue = GLOBAL_OPTION_LOOKUP.get(optionName);

    if (takesValue !== undefined) {
      if (takesValue && !argument.includes("=")) index += 1;
      continue;
    }

    if (argument.startsWith("-")) continue;

    words.push(argument);
    if (words.length === 2) break;
  }

  return words;
}

function resolveSelectedDomain(argv: readonly string[]): string | undefined {
  return getLeadingCommandWords(argv)[0];
}

function inferCommand(argv: readonly string[]): string {
  return getLeadingCommandWords(argv).join(" ") || "startup";
}

export async function runCli(
  argv: readonly string[] = process.argv.slice(2),
): Promise<void> {
  const program = new Command();
  let activeContext = createCliContext({}, inferCommand(argv));

  try {
    assertSupportedRuntime();

    program
      .name("engineer-cli")
      .description(packageInfo.description ?? "Developer CLI")
      .version(packageInfo.version);
    registerGlobalOptions(program);
    program.exitOverride();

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

import { configureHttpRuntime } from "../../api/http/runtime.js";
import { CliError } from "../../utils/errors.js";
import type { CliContext } from "../context.js";
import type { CommandMetadata } from "../commands/metadata.js";

export async function runRootHooks(
  context: CliContext,
  metadata: CommandMetadata,
  options: { json?: boolean; text?: boolean },
): Promise<void> {
  if (options.json && options.text) {
    throw new CliError(
      "OUTPUT_MODE_CONFLICT",
      "Choose either --json or --text, not both.",
      {
        hint: "Use --json for Agent output or omit it for human-readable text.",
        exitCode: 2,
      },
    );
  }

  configureHttpRuntime({ timeoutMs: context.timeoutMs });

  const missing = (metadata.requiredEnv ?? []).filter(
    (name) => !process.env[name],
  );

  if (missing.length > 0) {
    throw new CliError(
      "CONFIG_REQUIRED",
      "Required configuration is missing.",
      {
        hint: "Set the required configuration and retry the command.",
        details: { missingEnvironmentVariables: missing },
        exitCode: 2,
      },
    );
  }

  if (metadata.access === "write" && metadata.writePolicy === "deny") {
    throw new CliError(
      "SAFETY_POLICY_DENIED",
      "This operation is blocked by the active safety policy.",
      {
        hint: "The operation cannot be enabled with --yes. Review the configured safety policy.",
        exitCode: 3,
      },
    );
  }
}

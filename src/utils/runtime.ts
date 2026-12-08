import { CliError } from "./errors.js";

export function assertSupportedRuntime(): void {
  const major = Number(process.versions.node.split(".")[0] ?? 0);

  if (!Number.isFinite(major) || major < 20) {
    throw new CliError(
      "UNSUPPORTED_RUNTIME",
      `Node.js 20 or newer is required; found ${process.versions.node}.`,
      {
        hint: "Install Node.js 20 LTS or newer and retry.",
        exitCode: 2,
      },
    );
  }
}

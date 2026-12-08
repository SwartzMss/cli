import { CliError } from "./errors.js";

export function assertSupportedRuntime(): void {
  const [major = 0, minor = 0] = process.versions.node
    .split(".")
    .map(Number);

  if (major < 18 || (major === 18 && minor < 19)) {
    throw new CliError(
      "UNSUPPORTED_RUNTIME",
      `Node.js 18.19.0 or newer is required; found ${process.versions.node}.`,
      {
        hint: "Use Node.js 18.19.0 or newer and retry.",
        exitCode: 2,
      },
    );
  }
}

import { CliError } from "../utils/errors.js";

export interface AuthProvider {
  getAccessToken(): Promise<string | null>;
}

export function createAuthRequiredError(authCommand?: string): CliError {
  return new CliError(
    "AUTH_REQUIRED",
    "Authentication is required for this API operation.",
    {
      hint: "Authenticate with the service account and retry the command.",
      ...(authCommand ? { authCommand } : {}),
      exitCode: 4,
    },
  );
}

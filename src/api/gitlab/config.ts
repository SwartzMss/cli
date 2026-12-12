import type { AuthProvider } from "../../auth/index.js";
import { CliError } from "../../utils/errors.js";

export interface GitLabConfig {
  readonly apiBaseUrl: string;
  readonly authProvider: AuthProvider;
  readonly timeoutMs: number;
}

function firstConfigured(...values: (string | undefined)[]): string | undefined {
  return values.find((value) => value !== undefined && value.trim() !== "")?.trim();
}

export function getGitLabConfig(timeoutMs: number): GitLabConfig {
  const configuredUrl = firstConfigured(
    process.env.ENGINEER_CLI_GITLAB_URL,
    process.env.LEAP_CLI_GITLAB_URL,
    process.env.GITLAB_URL,
  );
  const token = firstConfigured(
    process.env.ENGINEER_CLI_GITLAB_TOKEN,
    process.env.LEAP_CLI_GITLAB_TOKEN,
    process.env.GITLAB_TOKEN,
  );

  const missing: string[] = [];
  if (!configuredUrl) missing.push("ENGINEER_CLI_GITLAB_URL (or GITLAB_URL)");
  if (!token) missing.push("ENGINEER_CLI_GITLAB_TOKEN (or GITLAB_TOKEN)");

  if (missing.length > 0) {
    throw new CliError(
      "GITLAB_CONFIG_REQUIRED",
      "GitLab connection settings are incomplete.",
      {
        hint: "Configure the GitLab instance URL and a read_api access token, then retry.",
        details: { missing },
        exitCode: 2,
      },
    );
  }

  let instanceUrl: URL;
  try {
    instanceUrl = new URL(configuredUrl!);
  } catch {
    throw new CliError(
      "GITLAB_URL_INVALID",
      "The configured GitLab URL is invalid.",
      {
        hint: "Set ENGINEER_CLI_GITLAB_URL to the GitLab instance base URL, for example https://gitlab.example.com.",
        exitCode: 2,
      },
    );
  }

  if (
    (instanceUrl.protocol !== "https:" && instanceUrl.protocol !== "http:") ||
    instanceUrl.username !== "" ||
    instanceUrl.password !== "" ||
    instanceUrl.search !== "" ||
    instanceUrl.hash !== ""
  ) {
    throw new CliError(
      "GITLAB_URL_INVALID",
      "The configured GitLab URL must be an HTTP(S) instance URL without credentials, query, or fragment.",
      {
        hint: "Set ENGINEER_CLI_GITLAB_URL to the GitLab instance base URL.",
        exitCode: 2,
      },
    );
  }

  const basePath = instanceUrl.pathname.replace(/\/+$/, "");
  const apiPath = basePath.endsWith("/api/v4")
    ? basePath
    : basePath + "/api/v4";

  return {
    apiBaseUrl: instanceUrl.origin + apiPath,
    authProvider: {
      getAccessToken: async () => token!,
    },
    timeoutMs,
  };
}

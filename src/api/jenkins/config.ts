import { CliError } from "../../utils/errors.js";

export interface JenkinsConfig {
  readonly baseUrl: string;
  readonly authorizationHeader: string;
  readonly timeoutMs: number;
}

function firstConfigured(...values: (string | undefined)[]): string | undefined {
  return values.find((value) => value !== undefined && value.trim() !== "")?.trim();
}

export function getJenkinsConfig(timeoutMs: number): JenkinsConfig {
  const configuredUrl = firstConfigured(
    process.env.ENGINEER_CLI_JENKINS_URL,
    process.env.LEAP_CLI_JENKINS_URL,
    process.env.JENKINS_URL,
  );
  const username = firstConfigured(
    process.env.ENGINEER_CLI_JENKINS_USER,
    process.env.LEAP_CLI_JENKINS_USER,
    process.env.JENKINS_USER,
  );
  const token = firstConfigured(
    process.env.ENGINEER_CLI_JENKINS_TOKEN,
    process.env.LEAP_CLI_JENKINS_TOKEN,
    process.env.JENKINS_API_TOKEN,
    process.env.JENKINS_TOKEN,
  );

  const missing: string[] = [];
  if (!configuredUrl) missing.push("ENGINEER_CLI_JENKINS_URL (or JENKINS_URL)");
  if (!username) missing.push("ENGINEER_CLI_JENKINS_USER (or JENKINS_USER)");
  if (!token) {
    missing.push(
      "ENGINEER_CLI_JENKINS_TOKEN (or JENKINS_API_TOKEN / JENKINS_TOKEN)",
    );
  }

  if (missing.length > 0) {
    throw new CliError(
      "JENKINS_CONFIG_REQUIRED",
      "Jenkins connection settings are incomplete.",
      {
        hint: "Configure the Jenkins instance URL, username, and user API token, then retry.",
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
      "JENKINS_URL_INVALID",
      "The configured Jenkins URL is invalid.",
      {
        hint: "Set ENGINEER_CLI_JENKINS_URL to the Jenkins base URL, including any reverse-proxy context path.",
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
      "JENKINS_URL_INVALID",
      "The configured Jenkins URL must be an HTTP(S) base URL without embedded credentials, query, or fragment.",
      {
        hint: "Put the Jenkins username and API token in the dedicated environment variables, not in the URL.",
        exitCode: 2,
      },
    );
  }

  const basePath = instanceUrl.pathname.replace(/\/+$/, "");
  const basicCredentials = Buffer.from(
    `${username!}:${token!}`,
    "utf8",
  ).toString("base64");

  return {
    baseUrl: instanceUrl.origin + basePath,
    authorizationHeader: `Basic ${basicCredentials}`,
    timeoutMs,
  };
}

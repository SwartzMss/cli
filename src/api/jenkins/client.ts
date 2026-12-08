import type { z } from "zod";
import type { CliContext } from "../../cli/context.js";
import { CliError } from "../../utils/errors.js";
import {
  requestJsonWithMetadata,
  requestText,
  type JsonResponse,
} from "../http/client.js";
import { getJenkinsConfig } from "./config.js";

export function buildJenkinsJobPath(job: string): string {
  const normalized = job.trim();
  const segments = normalized.split("/");

  if (
    !normalized ||
    segments.some((segment) =>
      segment === "" || segment === "." || segment === "..",
    )
  ) {
    throw new CliError(
      "INVALID_JENKINS_JOB",
      "Jenkins job must be a non-empty job name or folder/job path.",
      {
        hint: "Pass a Jenkins full name such as team/project or folder/subfolder/job.",
        exitCode: 2,
      },
    );
  }

  return segments
    .map((segment) => `job/${encodeURIComponent(segment)}`)
    .join("/");
}

export function buildJenkinsBuildSelector(value: string): string {
  if (/^[1-9][0-9]*$/.test(value)) {
    const number = Number(value);
    if (Number.isSafeInteger(number)) return String(number);
  }

  if (
    value === "lastBuild" ||
    value === "lastSuccessfulBuild" ||
    value === "lastFailedBuild" ||
    value === "lastCompletedBuild"
  ) {
    return value;
  }

  throw new CliError(
    "INVALID_JENKINS_BUILD",
    "Jenkins build must be a positive build number or a supported last-build selector.",
    {
      hint: "Use a build number, lastBuild, lastSuccessfulBuild, lastFailedBuild, or lastCompletedBuild.",
      exitCode: 2,
    },
  );
}

function buildUrl(baseUrl: string, path: string): URL {
  return new URL(path.replace(/^\/+/, ""), baseUrl.replace(/\/+$/, "") + "/");
}

function getRequestOptions(context: CliContext) {
  const config = getJenkinsConfig(context);
  return {
    config,
    options: {
      timeoutMs: config.timeoutMs,
      headers: {
        authorization: config.authorizationHeader,
        accept: "application/json",
      },
    },
  };
}

function normalizeJenkinsError(error: unknown): never {
  const status = error instanceof CliError
    ? error.details as { status?: number } | undefined
    : undefined;

  if (
    error instanceof CliError &&
    error.code === "HTTP_REQUEST_FAILED" &&
    status?.status === 404
  ) {
    throw new CliError(
      "JENKINS_RESOURCE_NOT_FOUND",
      "The Jenkins Job or Build could not be found at the configured instance.",
      {
        hint: "Verify the Jenkins base URL and context path, the full folder/job name, and the build number.",
        details: { status: 404 },
        exitCode: 4,
      },
    );
  }

  if (
    error instanceof CliError &&
    error.code === "PERMISSION_DENIED" &&
    status?.status === 403
  ) {
    throw new CliError(
      "JENKINS_AUTH_OR_PERMISSION_DENIED",
      "Jenkins rejected the request. The credentials may be invalid or the account may lack read permission.",
      {
        hint: "Verify the Jenkins URL, username, API token, and Job/Overall read permissions. Jenkins may return HTTP 403 for unauthenticated scripted clients.",
        details: { status: 403 },
        exitCode: 4,
      },
    );
  }

  throw error;
}

export async function requestJenkinsJson<T>(
  context: CliContext,
  path: string,
  schema: z.ZodType<T>,
  query?: Record<string, string | number>,
): Promise<JsonResponse<T>> {
  const { config, options } = getRequestOptions(context);
  const url = buildUrl(config.baseUrl, path);

  for (const [key, value] of Object.entries(query ?? {})) {
    url.searchParams.set(key, String(value));
  }

  try {
    return await requestJsonWithMetadata(url.toString(), schema, options);
  } catch (error) {
    normalizeJenkinsError(error);
  }
}

export async function requestJenkinsText(
  context: CliContext,
  path: string,
): Promise<string> {
  const { config, options } = getRequestOptions(context);
  const url = buildUrl(config.baseUrl, path);

  try {
    return await requestText(url.toString(), {
      ...options,
      headers: {
        ...options.headers,
        accept: "text/plain",
      },
    });
  } catch (error) {
    normalizeJenkinsError(error);
  }
}

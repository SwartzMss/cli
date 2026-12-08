import type { z } from "zod";
import type { CliContext } from "../../cli/context.js";
import { CliError } from "../../utils/errors.js";
import { requestJsonWithMetadata, type JsonResponse } from "../http/client.js";
import { getGitLabConfig } from "./config.js";

export function encodeGitLabProject(project: string): string {
  const normalized = project.trim();
  if (!normalized) {
    throw new CliError(
      "INVALID_GITLAB_PROJECT",
      "GitLab project is required.",
      {
        hint: "Pass a project ID or full path such as group/project.",
        exitCode: 2,
      },
    );
  }
  return encodeURIComponent(normalized);
}

export function buildGitLabProjectPath(project: string, suffix: string): string {
  return "projects/" + encodeGitLabProject(project) + "/" + suffix.replace(/^\/+/, "");
}

export async function requestGitLabJson<T>(
  context: CliContext,
  path: string,
  schema: z.ZodType<T>,
  query?: Record<string, string | number | boolean>,
): Promise<JsonResponse<T>> {
  const config = getGitLabConfig(context);
  const url = new URL(config.apiBaseUrl + "/" + path.replace(/^\/+/, ""));

  for (const [key, value] of Object.entries(query ?? {})) {
    url.searchParams.set(key, String(value));
  }

  return requestJsonWithMetadata(url.toString(), schema, {
    timeoutMs: config.timeoutMs,
    authProvider: config.authProvider,
  });
}

export interface GitLabPagination {
  readonly pagesFetched: number;
  readonly perPage: number;
  readonly truncated: boolean;
  readonly nextPage: number | null;
}

export interface GitLabListResult<T> {
  readonly items: T[];
  readonly pagination: GitLabPagination;
}

export async function requestGitLabList<T>(
  context: CliContext,
  path: string,
  schema: z.ZodType<T[]>,
  perPage = 100,
  maxPages = 10,
): Promise<GitLabListResult<T>> {
  const items: T[] = [];
  let page = 1;
  let pagesFetched = 0;
  let nextPage: number | null = null;
  let truncated = false;

  while (pagesFetched < maxPages) {
    const response = await requestGitLabJson(
      context,
      path,
      schema,
      { page, per_page: perPage },
    );
    items.push(...response.data);
    pagesFetched += 1;

    const nextPageHeader = response.headers.get("x-next-page");
    if (!nextPageHeader) {
      nextPage = null;
      break;
    }

    const parsedNextPage = Number(nextPageHeader);
    if (!Number.isInteger(parsedNextPage) || parsedNextPage <= page) {
      nextPage = null;
      break;
    }

    nextPage = parsedNextPage;
    if (pagesFetched >= maxPages) {
      truncated = true;
      break;
    }

    page = parsedNextPage;
  }

  return {
    items,
    pagination: {
      pagesFetched,
      perPage,
      truncated,
      nextPage: truncated ? nextPage : null,
    },
  };
}

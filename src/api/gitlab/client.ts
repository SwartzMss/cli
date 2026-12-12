import type { z } from "zod";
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

function buildGitLabUrl(
  apiBaseUrl: string,
  path: string,
  query?: Record<string, string | number | boolean>,
): URL {
  const url = new URL(apiBaseUrl + "/" + path.replace(/^\/+/, ""));

  for (const [key, value] of Object.entries(query ?? {})) {
    url.searchParams.set(key, String(value));
  }

  return url;
}

export async function requestGitLabJson<T>(
  timeoutMs: number,
  path: string,
  schema: z.ZodType<T>,
  query?: Record<string, string | number | boolean>,
): Promise<JsonResponse<T>> {
  const config = getGitLabConfig(timeoutMs);
  const url = buildGitLabUrl(config.apiBaseUrl, path, query);
  return requestJsonWithMetadata(url.href, schema, {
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

function readPageNumber(value: string | null): number | null {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function getNextPageReference(headers: Headers, url: URL): string | undefined {
  const links = headers.get("link") ?? "";
  for (const match of links.matchAll(/<([^<>]+)>([^<]*)/g)) {
    const relation = match[2]?.match(/;\s*rel\s*=\s*(?:"([^"]+)"|([^;,\s]+))/i);
    if ((relation?.[1] ?? relation?.[2])?.toLowerCase().split(/\s+/).includes("next")) {
      return match[1];
    }
  }

  const nextPage = readPageNumber(headers.get("x-next-page"));
  if (nextPage !== null && nextPage > (readPageNumber(url.searchParams.get("page")) ?? 0)) {
    const next = new URL(url);
    next.searchParams.set("page", String(nextPage));
    return next.href;
  }
}

export async function requestGitLabList<T>(
  timeoutMs: number,
  path: string,
  schema: z.ZodType<T[]>,
  perPage = 100,
  maxPages = 10,
): Promise<GitLabListResult<T>> {
  const config = getGitLabConfig(timeoutMs);
  const apiBase = new URL(config.apiBaseUrl);
  const visited = new Set<string>();
  const items: T[] = [];
  let url = buildGitLabUrl(config.apiBaseUrl, path, { page: 1, per_page: perPage });
  let pagesFetched = 0;
  let nextPage: number | null = null;
  let truncated = false;

  while (pagesFetched < maxPages) {
    visited.add(url.href);
    const response = await requestJsonWithMetadata(url.href, schema, {
      timeoutMs: config.timeoutMs,
      authProvider: config.authProvider,
    });
    items.push(...response.data);
    pagesFetched += 1;

    const current = new URL(response.url || url.href);
    const reference = getNextPageReference(response.headers, current);
    if (!reference) break;

    // Pagination links are server data. Keep authenticated requests within the configured API.
    const next = URL.canParse(reference, current) ? new URL(reference, current) : undefined;
    if (!next || next.origin !== apiBase.origin ||
        !next.pathname.startsWith(apiBase.pathname + "/") || next.username || next.password) {
      truncated = true;
      nextPage = null;
      break;
    }

    next.hash = "";
    nextPage = readPageNumber(next.searchParams.get("page"));
    if (pagesFetched >= maxPages || visited.has(next.href)) {
      truncated = true;
      break;
    }

    url = next;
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

import { z } from "zod";
import { createAuthRequiredError, type AuthProvider } from "../../auth/index.js";
import { CliError } from "../../utils/errors.js";
import { getHttpRuntimeConfig } from "./runtime.js";

const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface HttpRequestOptions extends Omit<RequestInit, "signal"> {
  timeoutMs?: number;
  retries?: number;
  authProvider?: AuthProvider;
  authCommand?: string;
}

export interface JsonResponse<T> {
  readonly data: T;
  readonly headers: Headers;
  readonly status: number;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function normalizeNetworkError(error: unknown): CliError {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  const timedOut =
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError");

  return new CliError(
    timedOut ? "HTTP_TIMEOUT" : "NETWORK_ERROR",
    timedOut ? "The HTTP request timed out." : "The HTTP request failed.",
    {
      hint: timedOut
        ? "Increase --timeout or check remote service latency."
        : "Check network connectivity, DNS, proxy configuration, and the remote service.",
      retryable: true,
      details: { causeType: errorName },
    },
  );
}

async function requestResponse(
  url: string,
  options: HttpRequestOptions = {},
): Promise<Response> {
  const {
    timeoutMs,
    retries,
    authProvider,
    authCommand,
    ...requestOptions
  } = options;

  const method = (requestOptions.method ?? "GET").toUpperCase();
  const isIdempotent = IDEMPOTENT_METHODS.has(method);
  const runtime = getHttpRuntimeConfig();
  const maxRetries = isIdempotent
    ? Math.max(0, retries ?? runtime.maxRetries)
    : 0;

  const headers = new Headers(requestOptions.headers);
  if (authProvider) {
    const token = await authProvider.getAccessToken();
    if (!token) throw createAuthRequiredError(authCommand);
    headers.set("authorization", `Bearer ${token}`);
  }

  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...requestOptions,
        method,
        headers,
        signal: AbortSignal.timeout(timeoutMs ?? runtime.timeoutMs),
      });

      if (!response.ok) {
        await response.text().catch(() => "");

        if (response.status === 401) {
          throw new CliError(
            "AUTH_REQUIRED",
            "The API rejected the current authentication credentials.",
            {
              hint: "Refresh or configure the service credentials and retry.",
              ...(authCommand ? { authCommand } : {}),
              details: { status: response.status },
              exitCode: 4,
            },
          );
        }

        if (response.status === 403) {
          throw new CliError(
            "PERMISSION_DENIED",
            "The authenticated account does not have permission for this operation.",
            {
              hint: "Check the account role and resource permissions.",
              details: { status: response.status },
              exitCode: 4,
            },
          );
        }

        throw new CliError(
          "HTTP_REQUEST_FAILED",
          `HTTP request failed with status ${response.status}.`,
          {
            hint: "Check the remote service response and retry if appropriate.",
            retryable: RETRYABLE_STATUSES.has(response.status),
            details: { status: response.status },
            exitCode: 5,
          },
        );
      }

      return response;
    } catch (error) {
      const normalized =
        error instanceof CliError ? error : normalizeNetworkError(error);

      if (
        isIdempotent &&
        normalized.retryable &&
        attempt < maxRetries
      ) {
        await delay(runtime.retryBaseDelayMs * 2 ** attempt);
        continue;
      }

      throw normalized;
    }
  }
}

export async function requestJsonWithMetadata<T>(
  url: string,
  schema: z.ZodType<T>,
  options: HttpRequestOptions = {},
): Promise<JsonResponse<T>> {
  const response = await requestResponse(url, options);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw normalizeNetworkError(error);
    }
    throw new CliError(
      "API_RESPONSE_INVALID_JSON",
      "The API response was not valid JSON.",
      {
        hint: "Check the API endpoint and response content type.",
        exitCode: 5,
      },
    );
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new CliError(
      "API_RESPONSE_INVALID",
      "The API response did not match the expected schema.",
      {
        hint: "Check the API version and update the response schema only after verifying the contract.",
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
        exitCode: 5,
      },
    );
  }

  return {
    data: parsed.data,
    headers: response.headers,
    status: response.status,
  };
}

export async function requestJson<T>(
  url: string,
  schema: z.ZodType<T>,
  options: HttpRequestOptions = {},
): Promise<T> {
  const response = await requestJsonWithMetadata(url, schema, options);
  return response.data;
}

export async function requestText(
  url: string,
  options: HttpRequestOptions = {},
): Promise<string> {
  const response = await requestResponse(url, options);
  try {
    return await response.text();
  } catch (error) {
    throw normalizeNetworkError(error);
  }
}

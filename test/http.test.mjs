import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";

import { requestJson, requestText } from "../dist/api/http/client.js";
import { resetHttpRuntimeConfig, configureHttpRuntime } from "../dist/api/http/runtime.js";

const responseSchema = z.object({ ok: z.boolean() });

function abortedBody() {
  return new Response(new ReadableStream({
    start(controller) {
      controller.error(new DOMException("Response body aborted", "AbortError"));
    },
  }));
}

test("HTTP client validates successful JSON responses with Zod", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  try {
    const result = await requestJson(
      "https://example.invalid/status",
      responseSchema,
    );
    assert.deepEqual(result, { ok: true });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("HTTP client reports response schema paths", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ ok: "not-a-boolean" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  try {
    await assert.rejects(
      requestJson("https://example.invalid/status", responseSchema),
      (error) =>
        error.code === "API_RESPONSE_INVALID" &&
        error.details.some((issue) => issue.path === "ok"),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("HTTP client reports a timeout while reading the JSON response body", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => abortedBody();

  try {
    await assert.rejects(
      requestJson("https://example.invalid/status", responseSchema, { retries: 0 }),
      (error) => error.code === "HTTP_TIMEOUT",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GET retries body timeouts for JSON and text responses", async () => {
  const originalFetch = globalThis.fetch;
  const url = "https://example.invalid/status";
  configureHttpRuntime({ retryBaseDelayMs: 1 });
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts++;
    return attempts % 2 === 1 ? abortedBody() : new Response('{"ok":true}');
  };

  try {
    assert.deepEqual(await requestJson(url, responseSchema, { retries: 1 }), { ok: true });
    assert.equal(attempts, 2);
    assert.equal(await requestText(url, { retries: 1 }), '{"ok":true}');
    assert.equal(attempts, 4);
  } finally {
    globalThis.fetch = originalFetch;
    resetHttpRuntimeConfig();
  }
});

test("POST does not retry a response body timeout", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts++;
    return abortedBody();
  };

  try {
    await assert.rejects(
      requestJson("https://example.invalid/write", responseSchema, { method: "POST", retries: 1 }),
      (error) => error.code === "HTTP_TIMEOUT",
    );
    assert.equal(attempts, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("HTTP client reports malformed JSON separately from a network error", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"ok":');

  try {
    await assert.rejects(
      requestJson("https://example.invalid/status", responseSchema),
      (error) => error.code === "API_RESPONSE_INVALID_JSON",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GET retries retryable server errors", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  configureHttpRuntime({ maxRetries: 1, retryBaseDelayMs: 1 });
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) return new Response("busy", { status: 503 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    const result = await requestJson(
      "https://example.invalid/status",
      responseSchema,
    );
    assert.deepEqual(result, { ok: true });
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = originalFetch;
    resetHttpRuntimeConfig();
  }
});

test("POST is not automatically retried", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    return new Response("busy", { status: 503 });
  };

  try {
    await assert.rejects(
      requestJson("https://example.invalid/write", responseSchema, {
        method: "POST",
        retries: 4,
      }),
      (error) => error.code === "HTTP_REQUEST_FAILED",
    );
    assert.equal(attempts, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("missing auth token returns an actionable authentication error", async () => {
  await assert.rejects(
    requestJson("https://example.invalid/private", responseSchema, {
      authProvider: { getAccessToken: async () => null },
      authCommand: "engineer-cli auth login",
    }),
    (error) =>
      error.code === "AUTH_REQUIRED" &&
      error.toPayload().authCommand === "engineer-cli auth login",
  );
});

test("HTTP 401 includes the configured authentication recovery command", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("unauthorized", { status: 401 });

  try {
    await assert.rejects(
      requestJson("https://example.invalid/private", responseSchema, {
        authCommand: "engineer-cli auth login",
      }),
      (error) =>
        error.code === "AUTH_REQUIRED" &&
        error.toPayload().authCommand === "engineer-cli auth login",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

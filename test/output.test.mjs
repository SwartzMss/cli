import assert from "node:assert/strict";
import test from "node:test";

import { createCliContext } from "../dist/cli/context.js";
import {
  createErrorEnvelope,
  createSuccessEnvelope,
  formatJsonEnvelope,
  formatTextError,
  formatTextSuccess,
} from "../dist/presenters/index.js";
import { CliError } from "../dist/utils/errors.js";

const context = createCliContext({ json: true }, "system status");

test("JSON result is a single compact line with the standard envelope", () => {
  const envelope = createSuccessEnvelope(
    { application: "engineer-cli" },
    context,
  );
  const output = formatJsonEnvelope(envelope);

  assert.equal(output.includes("\n"), false);
  assert.deepEqual(JSON.parse(output), {
    status: "success",
    data: { application: "engineer-cli" },
    error: null,
    context: {
      requestId: context.requestId,
      command: "system status",
      mode: "json",
    },
  });
});

test("preview results use the same envelope and a distinct status", () => {
  const envelope = createSuccessEnvelope(
    { changed: false },
    context,
    "preview",
  );

  assert.equal(envelope.status, "preview");
  assert.equal(envelope.error, null);
});

test("errors include stable code, repair hint, and authentication command", () => {
  const error = new CliError("AUTH_REQUIRED", "Authentication is required.", {
    hint: "Sign in and retry.",
    authCommand: "engineer-cli auth login",
    retryable: false,
  });
  const envelope = createErrorEnvelope(error, context);

  assert.deepEqual(envelope.error, {
    code: "AUTH_REQUIRED",
    message: "Authentication is required.",
    hint: "Sign in and retry.",
    authCommand: "engineer-cli auth login",
    retryable: false,
  });
  assert.match(formatTextError(envelope.error), /engineer-cli auth login/);
});

test("text presenter renders a readable summary", () => {
  assert.equal(
    formatTextSuccess({ application: "engineer-cli", version: "0.1.0" }),
    "Success\napplication: engineer-cli\nversion: 0.1.0",
  );
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  formatFailure,
  formatSuccess,
  parseOutputFormat,
} from "../dist/core/output.js";
import { CliError } from "../dist/core/errors.js";

test("JSON success output uses a stable envelope", () => {
  assert.equal(
    formatSuccess({ id: "repo-1" }),
    JSON.stringify({ ok: true, data: { id: "repo-1" } }, null, 2),
  );
});

test("text success output is readable", () => {
  assert.equal(
    formatSuccess({ name: "swartz", version: "0.1.0" }, "text"),
    "name: swartz\nversion: 0.1.0",
  );
});

test("JSON errors preserve code, message, and details", () => {
  const error = new CliError("NOT_FOUND", "Repository not found", {
    details: { repository: "owner/name" },
  });

  assert.deepEqual(JSON.parse(formatFailure(error)), {
    ok: false,
    error: {
      code: "NOT_FOUND",
      message: "Repository not found",
      details: { repository: "owner/name" },
    },
  });
});

test("unknown output formats safely fall back to JSON", () => {
  assert.equal(parseOutputFormat("yaml"), "json");
});

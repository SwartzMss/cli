import assert from "node:assert/strict";
import test from "node:test";

import { executeWrite } from "../dist/utils/safety/write.js";

function createContext(overrides = {}) {
  return {
    requestId: "test-request",
    command: "settings update",
    outputMode: "json",
    yes: false,
    dryRun: false,
    verbose: false,
    timeoutMs: 20_000,
    ...overrides,
  };
}

test("write operations preview by default and do not commit", async () => {
  let commits = 0;
  const result = await executeWrite(createContext(), {
    preview: async () => ({ changed: true }),
    commit: async () => {
      commits += 1;
      return { saved: true };
    },
  });

  assert.equal(result.status, "preview");
  assert.deepEqual(result.data, { changed: true });
  assert.equal(commits, 0);
});

test("--yes explicitly commits a write operation", async () => {
  let commits = 0;
  const result = await executeWrite(createContext({ yes: true }), {
    preview: async () => ({ changed: true }),
    commit: async () => {
      commits += 1;
      return { saved: true };
    },
  });

  assert.equal(result.status, "success");
  assert.deepEqual(result.data, { saved: true });
  assert.equal(commits, 1);
});

test("--dry-run takes precedence over --yes", async () => {
  let commits = 0;
  const result = await executeWrite(
    createContext({ yes: true, dryRun: true }),
    {
      preview: async () => ({ changed: true }),
      commit: async () => {
        commits += 1;
        return { saved: true };
      },
    },
  );

  assert.equal(result.status, "preview");
  assert.equal(commits, 0);
});

test("deny policy cannot be bypassed with --yes", async () => {
  await assert.rejects(
    executeWrite(
      createContext({ yes: true }),
      {
        preview: async () => ({ changed: true }),
        commit: async () => ({ saved: true }),
      },
      "deny",
    ),
    (error) => error.code === "SAFETY_POLICY_DENIED",
  );
});

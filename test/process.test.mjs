import assert from "node:assert/strict";
import test from "node:test";

import { runCommand } from "../dist/core/process/run-command.js";

test("runCommand captures successful process output", async () => {
  const result = await runCommand(process.execPath, [
    "-e",
    "process.stdout.write('hello')",
  ]);

  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, "hello");
  assert.equal(result.stderr, "");
  assert.equal(result.timedOut, false);
});

test("runCommand returns non-zero exit codes without losing stderr", async () => {
  const result = await runCommand(process.execPath, [
    "-e",
    "process.stderr.write('failed'); process.exit(7)",
  ]);

  assert.equal(result.exitCode, 7);
  assert.equal(result.stderr, "failed");
});

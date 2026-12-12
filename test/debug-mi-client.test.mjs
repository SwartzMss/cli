import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { withGdbMi } from "../dist/runtime/debug/gdb/mi-client.js";

test("GDB/MI client communicates with a local debugger process without a shell", {
  skip: process.platform !== "linux",
}, async () => {
  const directory = await mkdtemp(join(tmpdir(), "engineer-cli-fake-gdb-"));
  const executable = join(directory, "fake gdb");
  const script = [
    "#!/usr/bin/env node",
    'const readline = require("node:readline");',
    "const input = readline.createInterface({ input: process.stdin });",
    'input.on("line", (line) => {',
    '  const match = line.match(/^(\\d+)(.*)$/);',
    "  if (!match) return;",
    "  const [, token, command] = match;",
    '  if (command === "-gdb-exit") {',
    '    process.stdout.write(token + "^exit\\n");',
    "    setImmediate(() => process.exit(0));",
    "    return;",
    "  }",
    '  process.stdout.write(token + \'^done,value="ok"\\n\');',
    "});",
    "",
  ].join("\n");

  try {
    await writeFile(executable, script, "utf8");
    await chmod(executable, 0o700);

    const result = await withGdbMi(
      { executable, timeoutMs: 2000 },
      async (client) => client.command("-gdb-set pagination off"),
    );

    assert.equal(result.kind, "result");
    assert.equal(result.recordClass, "done");
    assert.equal(result.results?.value, "ok");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

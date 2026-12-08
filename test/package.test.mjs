import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const packagePath = fileURLToPath(new URL("../package.json", import.meta.url));
const packageInfo = JSON.parse(await readFile(packagePath, "utf8"));

test("npm exposes the compiled entrypoint as the cli command", () => {
  assert.deepEqual(packageInfo.bin, {
    cli: "./dist/cli.js",
  });
});

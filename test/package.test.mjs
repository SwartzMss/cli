import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const packagePath = fileURLToPath(new URL("../package.json", import.meta.url));
const packageInfo = JSON.parse(await readFile(packagePath, "utf8"));

test("npm exposes the compiled entrypoint as the engineer-cli command", () => {
  assert.equal(packageInfo.name, "engineer-cli");
  assert.deepEqual(packageInfo.bin, {
    "engineer-cli": "./dist/cli.js",
  });
});


test("npm package includes the CLI output and bundled Skills", () => {
  assert.ok(packageInfo.files.includes("dist"));
  assert.ok(packageInfo.files.includes("skills"));
  assert.equal(packageInfo.scripts.postinstall, undefined);
});

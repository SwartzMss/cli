import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const packagePath = fileURLToPath(new URL("../package.json", import.meta.url));
const packageInfo = JSON.parse(await readFile(packagePath, "utf8"));

test("npm exposes the compiled entrypoint as the leap-cli command", () => {
  assert.equal(packageInfo.name, "leap-cli");
  assert.deepEqual(packageInfo.bin, {
    "leap-cli": "./dist/cli.js",
  });
});

test("all production dependencies are bundled for offline installation", () => {
  assert.deepEqual(
    [...packageInfo.bundleDependencies].sort(),
    Object.keys(packageInfo.dependencies).sort(),
  );
  assert.equal(packageInfo.scripts["pack:offline"], "node ./scripts/pack-offline.mjs");
});

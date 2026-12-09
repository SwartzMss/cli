import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const packagePath = fileURLToPath(new URL("../package.json", import.meta.url));
const lockPath = fileURLToPath(new URL("../package-lock.json", import.meta.url));
const packageInfo = JSON.parse(await readFile(packagePath, "utf8"));
const packageLock = JSON.parse(await readFile(lockPath, "utf8"));

test("npm exposes the compiled entrypoint as the leap-cli command", () => {
  assert.equal(packageInfo.name, "leap-cli");
  assert.deepEqual(packageInfo.bin, {
    "leap-cli": "./dist/cli.js",
  });
});

test("package-lock pins all production and development dependencies", () => {
  const root = packageLock.packages?.[""];

  assert.ok(root, "package-lock.json must contain the project root package");
  assert.equal(packageLock.name, packageInfo.name);
  assert.equal(packageLock.version, packageInfo.version);
  assert.deepEqual(root.dependencies, packageInfo.dependencies);
  assert.deepEqual(root.devDependencies, packageInfo.devDependencies);
});

test("offline dependency bundle command is available", () => {
  assert.equal(
    packageInfo.scripts["pack:offline-deps"],
    "node ./scripts/pack-offline-deps.mjs",
  );
});

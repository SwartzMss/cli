import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

function runCli(args) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    encoding: "utf8",
  });
}

test("CLI exposes help and version", () => {
  const help = runCli(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: swartz/);

  const version = runCli(["--version"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout.trim(), /^0\.1\.0$/);
});

test("info command returns the default JSON envelope", () => {
  const result = runCli(["info"]);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");

  const payload = JSON.parse(result.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.data.name, "swartz");
  assert.equal(payload.data.version, "0.1.0");
});

test("info command supports text output", () => {
  const result = runCli(["--format", "text", "info"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /name: swartz/);
});

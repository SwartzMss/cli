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

test("CLI exposes root and selected-domain help plus version", () => {
  const help = runCli(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /system/);
  assert.match(help.stdout, /gitlab/);
  assert.match(help.stdout, /jenkins/);
  assert.match(help.stdout, /^Usage: leap-cli\b/m);
  assert.doesNotMatch(help.stdout, /--verbose/);

  const domainHelp = runCli(["system", "--help"]);
  assert.equal(domainHelp.status, 0);
  assert.match(domainHelp.stdout, /status/);

  const gitlabHelp = runCli(["gitlab", "mr", "--help"]);
  assert.equal(gitlabHelp.status, 0);
  assert.match(gitlabHelp.stdout, /get/);
  assert.match(gitlabHelp.stdout, /diff/);
  assert.match(gitlabHelp.stdout, /approvals/);

  const jenkinsHelp = runCli(["jenkins", "job", "--help"]);
  assert.equal(jenkinsHelp.status, 0);
  assert.match(jenkinsHelp.stdout, /get/);
  assert.match(jenkinsHelp.stdout, /builds/);

  const buildHelp = runCli(["jenkins", "build", "--help"]);
  assert.equal(buildHelp.status, 0);
  assert.match(buildHelp.stdout, /log/);

  const skillsHelp = runCli(["skills", "--help"]);
  assert.equal(skillsHelp.status, 0);
  assert.match(skillsHelp.stdout, /list/);
  assert.match(skillsHelp.stdout, /install/);
  assert.match(skillsHelp.stdout, /update/);
  assert.match(skillsHelp.stdout, /uninstall/);

  const version = runCli(["--version"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout.trim(), /^0\.1\.0$/);
});

test("system status emits one JSON envelope to stdout and progress to stderr", () => {
  const result = runCli(["--json", "system", "status"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim().split(/\r?\n/).length, 1);

  const payload = JSON.parse(result.stdout);
  assert.equal(payload.status, "success");
  assert.equal(payload.error, null);
  assert.equal(payload.data.application, "leap-cli");
  assert.equal(payload.context.command, "system status");
  assert.equal(payload.context.mode, "json");

  const progress = JSON.parse(result.stderr.trim());
  assert.equal(progress.event, "progress");
  assert.equal(progress.context.command, "system status");
});

test("system status supports human-readable output", () => {
  const result = runCli(["system", "status"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Success/);
  assert.match(result.stdout, /nodeVersion:/);
  assert.match(result.stderr, /progress/);
});

test("global options are accepted before the first command domain", () => {
  const result = runCli(["--json", "--timeout", "5000", "system", "status"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, "success");
});

test("JSON parse errors use the same one-line stdout envelope", () => {
  const result = runCli(["--json", "unknown-domain"]);
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout.trim().split(/\r?\n/).length, 1);

  const payload = JSON.parse(result.stdout);
  assert.equal(payload.status, "error");
  assert.equal(payload.data, null);
  assert.equal(payload.error.code, "INVALID_ARGUMENTS");
  assert.match(payload.error.hint, /leap-cli --help/);
});

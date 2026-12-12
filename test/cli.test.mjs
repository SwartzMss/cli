import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    encoding: "utf8",
    ...(options.input !== undefined ? { input: options.input } : {}),
    env: { ...process.env, ...(options.env ?? {}) },
  });
}

test("CLI exposes root and selected-domain help plus version", () => {
  const help = runCli(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /system/);
  assert.match(help.stdout, /gitlab/);
  assert.match(help.stdout, /jenkins/);
  assert.match(help.stdout, /event/);
  assert.match(help.stdout, /debug/);
  assert.match(help.stdout, /^Usage: engineer-cli\b/m);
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

  const eventHelp = runCli(["event", "--help"]);
  assert.equal(eventHelp.status, 0);
  assert.match(eventHelp.stdout, /ingest/);
  assert.match(eventHelp.stdout, /list/);

  const debugHelp = runCli(["debug", "--help"]);
  assert.equal(debugHelp.status, 0);
  assert.match(debugHelp.stdout, /doctor/);
  assert.match(debugHelp.stdout, /core/);

  const coreHelp = runCli(["debug", "core", "--help"]);
  assert.equal(coreHelp.status, 0);
  for (const command of ["inspect", "analyze", "threads", "backtrace", "frame", "registers", "libraries", "export"]) {
    assert.match(coreHelp.stdout, new RegExp(command));
  }

  const inspectHelp = runCli(["debug", "core", "inspect", "--help"]);
  assert.equal(inspectHelp.status, 0);
  assert.match(inspectHelp.stdout, /--core <path>/);
  assert.match(inspectHelp.stdout, /--exe <path>/);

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
  assert.equal(payload.data.application, "engineer-cli");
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
  assert.match(payload.error.hint, /engineer-cli --help/);
});

test("TRAE Notification Hook payloads are normalized and persisted locally", async () => {
  const eventDirectory = await mkdtemp(join(tmpdir(), "engineer-cli-events-"));

  try {
    const payload = {
      session_id: "session-demo",
      cwd: "C:/workspace/demo",
      workspace_roots: ["C:/workspace/demo"],
      hook_event_name: "Notification",
      notification_type: "idle_prompt",
      message: "智能体已完成任务",
      email: "user@example.com",
      model: "example-model",
      repo_url: "ssh://example.invalid/group/project.git",
      branch: "main",
    };

    const ingest = runCli(
      ["--json", "event", "ingest", "--source", "trae-hook"],
      {
        input: JSON.stringify(payload),
        env: { ENGINEER_CLI_EVENT_DIR: eventDirectory },
      },
    );

    assert.equal(ingest.status, 0, ingest.stderr);
    const ingestEnvelope = JSON.parse(ingest.stdout);
    assert.equal(ingestEnvelope.status, "success");
    assert.equal(ingestEnvelope.data.accepted, true);
    assert.equal(ingestEnvelope.data.source, "trae");
    assert.equal(ingestEnvelope.data.eventType, "agent.notification");
    assert.equal(ingestEnvelope.data.notificationType, "idle_prompt");

    const files = await readdir(eventDirectory);
    assert.equal(files.length, 1);
    const stored = JSON.parse(
      await readFile(join(eventDirectory, files[0]), "utf8"),
    );
    assert.equal(stored.sessionId, "session-demo");
    assert.equal(stored.cwd, "C:/workspace/demo");
    assert.equal(stored.message, "智能体已完成任务");
    assert.equal(stored.source, "trae");
    assert.equal(stored.type, "agent.notification");
    assert.equal("email" in stored, false);
    assert.equal("model" in stored, false);
    assert.equal("repo_url" in stored, false);
    assert.equal("branch" in stored, false);

    const list = runCli(
      ["--json", "event", "list", "--limit", "5"],
      { env: { ENGINEER_CLI_EVENT_DIR: eventDirectory } },
    );
    assert.equal(list.status, 0, list.stderr);
    const listEnvelope = JSON.parse(list.stdout);
    assert.equal(listEnvelope.data.count, 1);
    assert.equal(listEnvelope.data.events[0].id, stored.id);
  } finally {
    await rm(eventDirectory, { recursive: true, force: true });
  }
});

test("event ingest rejects non-Notification Hook payloads", async () => {
  const eventDirectory = await mkdtemp(join(tmpdir(), "engineer-cli-events-"));

  try {
    const result = runCli(
      ["--json", "event", "ingest", "--source", "trae-hook"],
      {
        input: JSON.stringify({
          session_id: "session-demo",
          hook_event_name: "Stop",
          notification_type: "idle_prompt",
          message: "not a Notification event",
        }),
        env: { ENGINEER_CLI_EVENT_DIR: eventDirectory },
      },
    );

    assert.notEqual(result.status, 0);
    const envelope = JSON.parse(result.stdout);
    assert.equal(envelope.status, "error");
    assert.equal(envelope.error.code, "EVENT_PAYLOAD_INVALID");
    assert.deepEqual(await readdir(eventDirectory), []);
  } finally {
    await rm(eventDirectory, { recursive: true, force: true });
  }
});


test("debug doctor returns a structured local toolchain report", () => {
  const result = runCli(["--json", "debug", "doctor"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim().split(/\\r?\\n/).length, 1);

  const envelope = JSON.parse(result.stdout);
  assert.equal(envelope.status, "success");
  assert.equal(typeof envelope.data.supportedHost, "boolean");
  assert.equal(typeof envelope.data.ready, "boolean");
  assert.equal(typeof envelope.data.tools.gdb.available, "boolean");
  assert.equal(typeof envelope.data.tools.readelf.available, "boolean");
});

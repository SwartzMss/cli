import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

function commandAvailable(command) {
  const result = spawnSync("sh", ["-c", "command -v \"$1\" >/dev/null 2>&1", "check", command]);
  return result.status === 0;
}

function runCli(args, debugDirectory) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      ENGINEER_CLI_DEBUG_DIR: debugDirectory,
    },
  });
}

function jsonResult(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const envelope = JSON.parse(result.stdout);
  assert.equal(envelope.status, "success", JSON.stringify(envelope.error));
  return envelope.data;
}

test("Linux Core workflow runs against a real GDB-generated Core Dump", {
  skip: process.env.ENGINEER_CLI_RUN_DEBUG_INTEGRATION !== "1" ||
    process.platform !== "linux" ||
    !commandAvailable("gdb") ||
    !commandAvailable("gcc") ||
    !commandAvailable("readelf"),
}, async () => {
  const directory = await mkdtemp(join(tmpdir(), "engineer-cli-core-integration-"));
  const source = join(directory, "crash.c");
  const executable = join(directory, "crash-app");
  const generatedCore = join(directory, "core.dump");
  const core = join(directory, 'core "with spaces".dump');
  const debugDirectory = join(directory, "debug-state");
  const report = join(directory, "core-report.md");

  const sourceCode = [
    "#include <signal.h>",
    "__attribute__((noinline)) static void crash_leaf(int leafValue) {",
    "  volatile int *pointer = (volatile int *)0;",
    "  *pointer = leafValue;",
    "}",
    "__attribute__((noinline)) static void crash_middle(int middleValue) {",
    "  crash_leaf(middleValue);",
    "}",
    "int main(void) {",
    "  crash_middle(42);",
    "  return 0;",
    "}",
    "",
  ].join("\n");

  try {
    await writeFile(source, sourceCode, "utf8");
    const compile = spawnSync(
      "gcc",
      ["-g", "-O0", "-fno-omit-frame-pointer", "-o", executable, source],
      { encoding: "utf8" },
    );
    assert.equal(compile.status, 0, compile.stderr);

    const generateCore = spawnSync(
      "gdb",
      [
        "--nx",
        "--batch",
        "--quiet",
        "-ex",
        "run",
        "-ex",
        `generate-core-file ${generatedCore}`,
        "--args",
        executable,
      ],
      { encoding: "utf8", timeout: 30_000 },
    );
    assert.equal(
      generateCore.status,
      0,
      `GDB did not generate the integration Core.\n${generateCore.stdout}\n${generateCore.stderr}`,
    );
    await rename(generatedCore, core);
    await access(core, constants.R_OK);

    const inspection = jsonResult(runCli([
      "--json",
      "debug",
      "core",
      "inspect",
      "--core",
      core,
      "--exe",
      executable,
    ], debugDirectory));
    assert.equal(inspection.compatible, true);
    assert.equal(inspection.core.type.startsWith("CORE"), true);
    assert.ok(inspection.executable.buildId);

    const analysis = jsonResult(runCli([
      "--json",
      "debug",
      "core",
      "analyze",
      "--core",
      core,
      "--exe",
      executable,
      "--gdb-timeout",
      "30000",
    ], debugDirectory));

    assert.match(analysis.analysisId, /^core-[a-f0-9]{12}$/);
    assert.equal(analysis.stop?.signal, "SIGSEGV", JSON.stringify(analysis));
    assert.ok(analysis.threadCount >= 1);
    assert.ok(analysis.initialBacktrace.length >= 1);

    const threads = jsonResult(runCli([
      "--json",
      "debug",
      "core",
      "threads",
      "--analysis",
      analysis.analysisId,
    ], debugDirectory));
    assert.ok(threads.threads.length >= 1);

    const backtraces = jsonResult(runCli([
      "--json",
      "debug",
      "core",
      "backtrace",
      "--analysis",
      analysis.analysisId,
      "--all",
    ], debugDirectory));
    assert.ok(backtraces.backtraces.length >= 1);
    assert.ok(backtraces.backtraces.some((item) => item.frames.length >= 1));

    const threadId = analysis.currentThreadId ?? threads.threads[0].id;
    const frame = jsonResult(runCli([
      "--json",
      "debug",
      "core",
      "frame",
      "--analysis",
      analysis.analysisId,
      "--thread",
      threadId,
      "--frame",
      "0",
      "--locals",
    ], debugDirectory));
    assert.equal(frame.threadId, threadId);
    assert.ok(frame.frame);

    const callerFrame = jsonResult(runCli([
      "--json",
      "debug",
      "core",
      "frame",
      "--analysis",
      analysis.analysisId,
      "--thread",
      threadId,
      "--frame",
      "1",
      "--locals",
    ], debugDirectory));
    assert.equal(callerFrame.frameLevel, 1);
    assert.equal(callerFrame.frame.function, "crash_middle");
    assert.deepEqual(
      callerFrame.arguments.map((argument) => argument.name),
      ["middleValue"],
    );

    const registers = jsonResult(runCli([
      "--json",
      "debug",
      "core",
      "registers",
      "--analysis",
      analysis.analysisId,
      "--thread",
      threadId,
    ], debugDirectory));
    assert.ok(registers.registers.length >= 1);

    const libraries = jsonResult(runCli([
      "--json",
      "debug",
      "core",
      "libraries",
      "--analysis",
      analysis.analysisId,
    ], debugDirectory));
    assert.ok(Array.isArray(libraries.libraries));

    const exported = jsonResult(runCli([
      "--json",
      "debug",
      "core",
      "export",
      "--analysis",
      analysis.analysisId,
      "--format",
      "markdown",
      "--output",
      report,
    ], debugDirectory));
    assert.equal(exported.path, report);
    assert.match(await readFile(report, "utf8"), /Core Dump Analysis Evidence/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

import assert from "node:assert/strict";
import { appendFile, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  assertAnalysisInputsUnchanged,
  createAnalysisSession,
  listSessionEvidence,
  readAnalysisSession,
  writeSessionEvidence,
} from "../dist/runtime/debug/core/session-store.js";

test("Analysis Session persists evidence and detects changed input files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "engineer-cli-debug-session-"));
  const previousRoot = process.env.ENGINEER_CLI_DEBUG_DIR;
  const corePath = join(directory, "core.elf");
  const executablePath = join(directory, "application");
  process.env.ENGINEER_CLI_DEBUG_DIR = directory;

  try {
    await writeFile(corePath, "core-data");
    await writeFile(executablePath, "executable-data");

    async function metadata(path) {
      const absolutePath = await realpath(path);
      const fileStat = await stat(absolutePath);
      return {
        path: absolutePath,
        size: fileStat.size,
        mtimeMs: fileStat.mtimeMs,
        device: Number(fileStat.dev),
        inode: Number(fileStat.ino),
        elfClass: "ELF64",
        dataEncoding: "little endian",
        type: "CORE",
        machine: "x86-64",
      };
    }

    const manifest = await createAnalysisSession({
      core: await metadata(corePath),
      executable: await metadata(executablePath),
      settings: {
        gdbPath: "/usr/bin/gdb",
        gdbVersion: "GNU gdb test",
        gdbTimeoutMs: 60_000,
      },
    });

    await writeSessionEvidence(manifest.analysisId, "initial.json", {
      signal: "SIGSEGV",
      threadCount: 2,
    });

    const stored = await readAnalysisSession(manifest.analysisId);
    assert.equal(stored.analysisId, manifest.analysisId);
    assert.equal(stored.core.path, await realpath(corePath));
    assert.deepEqual(await listSessionEvidence(manifest.analysisId), [
      {
        name: "initial.json",
        data: { signal: "SIGSEGV", threadCount: 2 },
      },
    ]);

    await assertAnalysisInputsUnchanged(stored);
    await appendFile(corePath, "-changed");
    await assert.rejects(
      assertAnalysisInputsUnchanged(stored),
      (error) => error.code === "ANALYSIS_INPUT_CHANGED",
    );
  } finally {
    if (previousRoot === undefined) delete process.env.ENGINEER_CLI_DEBUG_DIR;
    else process.env.ENGINEER_CLI_DEBUG_DIR = previousRoot;
    await rm(directory, { recursive: true, force: true });
  }
});

test("Analysis Session rejects path-like IDs", async () => {
  await assert.rejects(
    readAnalysisSession("../outside"),
    (error) => error.code === "INVALID_ARGUMENTS",
  );
});

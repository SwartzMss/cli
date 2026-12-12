import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { inspectCoreInputs } from "../dist/runtime/debug/elf/inspect.js";

test("ELF inspector validates Core and executable architecture and reads Build ID", {
  skip: process.platform !== "linux",
}, async () => {
  const directory = await mkdtemp(join(tmpdir(), "engineer-cli-elf-"));
  const readelf = join(directory, "fake readelf");
  const core = join(directory, "core.elf");
  const executable = join(directory, "application.elf");
  const armExecutable = join(directory, "application-arm.elf");
  const script = [
    "#!/bin/sh",
    'if [ "$1" = "-n" ]; then',
    '  echo "Build ID: abcdef012345"',
    "elif [ \"$1\" = \"-S\" ]; then",
    '  echo "Section Headers: .debug_info"',
    "else",
    '  case "$2" in *core.elf*) type="CORE (Core file)" ;; *) type="DYN (Position-Independent Executable file)" ;; esac',
    '  case "$2" in *arm*) machine="AArch64" ;; *) machine="Advanced Micro Devices X86-64" ;; esac',
    '  echo "ELF Header:"',
    '  echo "  Class: ELF64"',
    '  echo "  Data: little endian"',
    '  echo "  Type: $type"',
    '  echo "  Machine: $machine"',
    "fi",
    "",
  ].join("\n");

  try {
    await writeFile(readelf, script, "utf8");
    await chmod(readelf, 0o700);
    await writeFile(core, "core");
    await writeFile(executable, "elf");
    await writeFile(armExecutable, "elf");

    const result = await inspectCoreInputs(core, executable, { executable: readelf });
    assert.equal(result.compatible, true);
    assert.equal(result.architecture.machine, "Advanced Micro Devices X86-64");
    assert.equal(result.executable.buildId, "abcdef012345");
    assert.equal(result.executable.embeddedDebugInfo, true);

    await assert.rejects(
      inspectCoreInputs(core, armExecutable, { executable: readelf }),
      (error) => error.code === "CORE_ELF_ARCH_MISMATCH",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { inspectCoreInputs } from "../dist/runtime/debug/elf/inspect.js";

test("ELF inspector validates Core and executable architecture and reads Build ID", {
  skip: process.platform !== "linux",
}, async () => {
  const directory = await mkdtemp(join(tmpdir(), "leap-cli-elf-"));
  const readelf = join(directory, "fake readelf");
  const core = join(directory, "core.elf");
  const executable = join(directory, "application.elf");
  const armExecutable = join(directory, "application-arm.elf");
  const script = [
    "#!/usr/bin/env node",
    'const args = process.argv.slice(2);',
    "const path = args.at(-1) || '';",
    'if (args.includes("-n")) {',
    '  process.stdout.write("Displaying notes found in: .note.gnu.build-id\\n    Build ID: abcdef012345\\n");',
    "  process.exit(0);",
    "}",
    'const isCore = path.includes("core.elf");',
    'const isArm = path.includes("arm");',
    'const machine = isArm ? "AArch64" : "Advanced Micro Devices X86-64";',
    'process.stdout.write("ELF Header:\\n  Class:                             ELF64\\n  Data:                              2\\'s complement, little endian\\n  Type:                              " + (isCore ? "CORE (Core file)" : "DYN (Position-Independent Executable file)") + "\\n  Machine:                           " + machine + "\\n");',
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

    await assert.rejects(
      inspectCoreInputs(core, armExecutable, { executable: readelf }),
      (error) => error.code === "CORE_ELF_ARCH_MISMATCH",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

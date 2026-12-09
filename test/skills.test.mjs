import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

function runJson(args) {
  const result = spawnSync(process.execPath, [cliPath, "--json", ...args], {
    encoding: "utf8",
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.ok(result.stdout.trim(), result.stderr);
  return {
    exitCode: result.status,
    stderr: result.stderr,
    payload: JSON.parse(result.stdout.trim()),
  };
}

async function isMissing(path) {
  try {
    await stat(path);
    return false;
  } catch (error) {
    return error !== null && typeof error === "object" && "code" in error && error.code === "ENOENT";
  }
}

test("TRAE Skills can be listed, previewed, installed, updated, and safely uninstalled", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "leap-cli-trae-skills-"));
  const targetRoot = join(workspace, ".trae", "skills");
  const skillDirectory = join(targetRoot, "gitlab-mr-review");
  const markerPath = join(skillDirectory, ".leap-cli-managed.json");

  try {
    const list = runJson([
      "skills", "list", "--scope", "project", "--workspace", workspace,
    ]);
    assert.equal(list.exitCode, 0, list.stderr);
    assert.equal(list.payload.status, "success");
    assert.equal(list.payload.data.agent, "TRAE");
    assert.equal(list.payload.data.scope, "project");
    assert.ok(
      list.payload.data.skills.some((skill) => skill.name === "gitlab-mr-review"),
    );
    assert.equal(
      list.payload.data.skills.find((skill) => skill.name === "gitlab-mr-review").status,
      "not-installed",
    );
    assert.equal(await isMissing(join(workspace, ".trae")), true);

    const preview = runJson([
      "skills", "install", "gitlab-mr-review",
      "--scope", "project", "--workspace", workspace,
    ]);
    assert.equal(preview.exitCode, 0, preview.stderr);
    assert.equal(preview.payload.status, "preview");
    assert.equal(preview.payload.data.actions[0].action, "install");
    assert.equal(await isMissing(skillDirectory), true);

    const installed = runJson([
      "--yes", "skills", "install", "gitlab-mr-review",
      "--scope", "project", "--workspace", workspace,
    ]);
    assert.equal(installed.exitCode, 0, installed.stderr);
    assert.equal(installed.payload.status, "success");
    assert.deepEqual(installed.payload.data.installed, ["gitlab-mr-review"]);
    assert.match(await readFile(join(skillDirectory, "SKILL.md"), "utf8"), /name: gitlab-mr-review/);

    const marker = JSON.parse(await readFile(markerPath, "utf8"));
    assert.equal(marker.managedBy, "leap-cli");
    assert.equal(marker.skillName, "gitlab-mr-review");
    assert.equal(typeof marker.packageVersion, "string");

    const updatePreview = runJson([
      "skills", "update", "gitlab-mr-review",
      "--scope", "project", "--workspace", workspace,
    ]);
    assert.equal(updatePreview.exitCode, 0, updatePreview.stderr);
    assert.equal(updatePreview.payload.status, "preview");
    assert.equal(updatePreview.payload.data.actions[0].action, "update");

    const localFile = join(skillDirectory, "local-edit.txt");
    await writeFile(localFile, "local custom content", "utf8");
    const updated = runJson([
      "--yes", "skills", "update", "gitlab-mr-review",
      "--scope", "project", "--workspace", workspace,
    ]);
    assert.equal(updated.exitCode, 0, updated.stderr);
    assert.equal(updated.payload.status, "success");
    assert.deepEqual(updated.payload.data.updated, ["gitlab-mr-review"]);
    assert.equal(await isMissing(localFile), true);

    const uninstallPreview = runJson([
      "skills", "uninstall", "gitlab-mr-review",
      "--scope", "project", "--workspace", workspace,
    ]);
    assert.equal(uninstallPreview.exitCode, 0, uninstallPreview.stderr);
    assert.equal(uninstallPreview.payload.status, "preview");
    assert.equal(await isMissing(skillDirectory), false);

    const uninstalled = runJson([
      "--yes", "skills", "uninstall", "gitlab-mr-review",
      "--scope", "project", "--workspace", workspace,
    ]);
    assert.equal(uninstalled.exitCode, 0, uninstalled.stderr);
    assert.equal(uninstalled.payload.status, "success");
    assert.deepEqual(uninstalled.payload.data.uninstalled, ["gitlab-mr-review"]);
    assert.equal(await isMissing(skillDirectory), true);

    await mkdir(skillDirectory, { recursive: true });
    const userFile = join(skillDirectory, "SKILL.md");
    await writeFile(userFile, "user-owned skill", "utf8");
    const conflict = runJson([
      "--yes", "skills", "install", "gitlab-mr-review",
      "--scope", "project", "--workspace", workspace,
    ]);
    assert.notEqual(conflict.exitCode, 0);
    assert.equal(conflict.payload.status, "error");
    assert.equal(conflict.payload.error.code, "SKILL_INSTALL_CONFLICT");
    assert.equal(await readFile(userFile, "utf8"), "user-owned skill");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

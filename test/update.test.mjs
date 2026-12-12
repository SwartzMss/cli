import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { promisify } from "node:util";

const exec = promisify(execFile);
const repo = fileURLToPath(new URL("../", import.meta.url));

test("system update uses npm's active global installation and internal registry", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "engineer-update-"));
  const prefix = join(dir, "global");
  const fixture = join(dir, "fixture");
  const npmrc = join(dir, "npmrc");
  await mkdir(fixture);
  await writeFile(npmrc, "");
  const env = {
    ...process.env,
    npm_config_prefix: prefix,
    npm_config_cache: join(dir, "cache"),
    npm_config_userconfig: npmrc,
    npm_config_offline: "false",
    npm_config_noproxy: "127.0.0.1",
  };
  t.after(() => rm(dir, { recursive: true, force: true }));

  const npmEntry = process.env.npm_execpath ?? (
    process.platform === "win32"
      ? join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js")
      : undefined
  );
  const npm = (args, cwd) => npmEntry
    ? exec(process.execPath, [npmEntry, ...args], { cwd, env })
    : exec("npm", args, { cwd, env });
  const { stdout: root } = await npm(["root", "--global"], dir);
  const installed = join(root.trim(), "engineer-cli");
  await mkdir(installed, { recursive: true });
  await cp(join(repo, "dist"), join(installed, "dist"), { recursive: true });
  // The fixture sits outside the repository so Node must resolve its dependencies here.
  for (const name of ["commander", "zod"]) {
    await cp(join(repo, "node_modules", name), join(installed, "node_modules", name), { recursive: true });
  }
  await cp(join(repo, "package.json"), join(installed, "package.json"));
  const { version: currentVersion } = JSON.parse(await readFile(join(repo, "package.json"), "utf8"));
  const nextVersion = `${Number(currentVersion.split(".")[0]) + 1}.0.0`;
  const releaseNotes = {
    reason: "Explain what changed before installation.",
    changes: ["Show the release reason", "List changes in JSON"],
  };
  const manifest = {
    name: "engineer-cli",
    version: nextVersion,
    bin: { "engineer-cli": "bin.js" },
    engineerReleaseNotes: { version: nextVersion, ...releaseNotes },
  };
  await writeFile(join(fixture, "package.json"), JSON.stringify(manifest));
  await writeFile(join(fixture, "bin.js"), `#!/usr/bin/env node\nconsole.log(${JSON.stringify(nextVersion)});\n`);
  await npm(["pack", "--ignore-scripts"], fixture);
  const tarball = await readFile(join(fixture, `engineer-cli-${nextVersion}.tgz`));

  let registry;
  let latest = currentVersion;
  let publishedNotes;
  let downloads = 0;
  const server = createServer((request, response) => {
    if (request.url === "/engineer-cli") {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({
        name: manifest.name,
        "dist-tags": { latest },
        versions: {
          [currentVersion]: { name: manifest.name, version: currentVersion },
          [nextVersion]: {
            ...manifest,
            engineerReleaseNotes: publishedNotes,
            dist: { tarball: `${registry}/release.tgz` },
          },
        },
      }));
    } else if (request.url === "/release.tgz") {
      downloads += 1;
      response.end(tarball);
    } else {
      response.writeHead(404).end();
    }
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  registry = `http://127.0.0.1:${server.address().port}`;

  const entry = join(installed, "dist", "cli.js");
  const update = async (filename, flags, configuredRegistry = registry) => {
    const result = await exec(process.execPath, [filename, "--json", ...flags, "system", "update"], {
      cwd: dir,
      env: { ...env, npm_config_registry: configuredRegistry },
    }).catch((error) => error);
    assert.equal(result.stdout.trim().split("\n").length, 1, result.stderr);
    return JSON.parse(result.stdout);
  };

  const source = await update(join(repo, "dist", "cli.js"), ["--yes"]);
  assert.equal(source.error.code, "UPDATE_UNSUPPORTED_INSTALL");
  const publicRegistry = await update(entry, ["--yes"], "https://registry.npmjs.org/");
  assert.equal(publicRegistry.error.code, "UPDATE_REGISTRY_REQUIRED");
  const current = await update(entry, ["--yes"]);
  assert.equal(current.status, "success", JSON.stringify(current.error));
  assert.equal(current.data.updated, false);

  latest = nextVersion;
  const preview = await update(entry, []);
  assert.equal(preview.status, "preview", JSON.stringify(preview.error));
  assert.deepEqual(preview.data, { currentVersion, latestVersion: nextVersion, updateAvailable: true });

  publishedNotes = { version: currentVersion, ...releaseNotes };
  const stale = await update(entry, []);
  assert.equal(stale.status, "preview");
  assert.equal(stale.data.releaseNotes, undefined);

  publishedNotes = manifest.engineerReleaseNotes;
  const withNotes = await update(entry, []);
  assert.deepEqual(withNotes.data.releaseNotes, releaseNotes);
  const { stdout: textPreview } = await exec(process.execPath, [entry, "system", "update"], {
    cwd: dir,
    env: { ...env, npm_config_registry: registry },
  });
  assert.ok(textPreview.includes(releaseNotes.reason));
  for (const change of releaseNotes.changes) assert.ok(textPreview.includes(change));

  const dryRun = await update(entry, ["--yes", "--dry-run"]);
  assert.equal(dryRun.status, "preview");
  assert.deepEqual(dryRun.data.releaseNotes, releaseNotes);
  assert.equal(downloads, 0);

  const confirmed = await update(entry, ["--yes"]);
  assert.equal(confirmed.status, "success", JSON.stringify(confirmed.error));
  assert.equal(confirmed.data.updated, true);
  assert.deepEqual(confirmed.data.releaseNotes, releaseNotes);
  const { stdout: installedOutput } = await exec(process.execPath, [join(installed, "bin.js")]);
  assert.equal(installedOutput.trim(), nextVersion);
  assert.equal(downloads, 1);
});

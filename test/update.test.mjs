import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { promisify } from "node:util";

const exec = promisify(execFile);
const repo = fileURLToPath(new URL("../", import.meta.url));

test("system update uses npm's active global installation and resolves the scoped registry", async (t) => {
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
  const { name: packageName, version: currentVersion } = JSON.parse(await readFile(join(repo, "package.json"), "utf8"));
  const installed = join(root.trim(), packageName);
  await mkdir(installed, { recursive: true });
  await cp(join(repo, "dist"), join(installed, "dist"), { recursive: true });
  // The fixture sits outside the repository so Node must resolve its dependencies here.
  for (const name of ["commander", "zod"]) {
    await cp(join(repo, "node_modules", name), join(installed, "node_modules", name), { recursive: true });
  }
  await cp(join(repo, "package.json"), join(installed, "package.json"));
  const nextVersion = `${Number(currentVersion.split(".")[0]) + 1}.0.0`;
  const changelogUrl = "https://github.com/SwartzMss/engineer-cli/blob/main/CHANGELOG.md";
  const manifest = {
    name: packageName,
    version: nextVersion,
    bin: { "engineer-cli": "bin.js" },
  };
  await writeFile(join(fixture, "package.json"), JSON.stringify(manifest));
  await writeFile(join(fixture, "bin.js"), `#!/usr/bin/env node\nconsole.log(${JSON.stringify(nextVersion)});\n`);
  const packed = await npm(["pack", "--ignore-scripts", "--json"], fixture);
  const [{ filename }] = JSON.parse(packed.stdout);
  const tarball = await readFile(join(fixture, filename));

  let registry;
  let latest = currentVersion;
  let downloads = 0;
  const server = createServer((request, response) => {
    if (decodeURIComponent(request.url) === `/${packageName}`) {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({
        name: manifest.name,
        "dist-tags": { latest },
        versions: {
          [currentVersion]: { name: manifest.name, version: currentVersion },
          [nextVersion]: {
            ...manifest,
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
  await writeFile(npmrc, `${packageName.split("/")[0]}:registry=${registry}\n`);
  env.npm_config_registry = "https://registry.npmjs.org/";

  const entry = join(installed, "dist", "cli.js");
  const update = async (filename, flags, updateEnv = env) => {
    const result = await exec(process.execPath, [filename, "--json", ...flags, "system", "update"], {
      cwd: dir,
      env: updateEnv,
    }).catch((error) => error);
    assert.equal(result.stdout.trim().split("\n").length, 1, result.stderr);
    return JSON.parse(result.stdout);
  };

  const source = await update(join(repo, "dist", "cli.js"), ["--yes"]);
  assert.equal(source.error.code, "UPDATE_UNSUPPORTED_INSTALL");

  const linkedPrefix = join(dir, "linked-global");
  const { stdout: linkedRoot } = await npm(["root", "--global", "--prefix", linkedPrefix], dir);
  const linkedPackage = join(linkedRoot.trim(), packageName);
  await mkdir(dirname(linkedPackage), { recursive: true });
  await symlink(repo, linkedPackage, "junction");
  const linked = await update(join(repo, "dist", "cli.js"), [], { ...env, npm_config_prefix: linkedPrefix });
  assert.equal(linked.error.code, "UPDATE_UNSUPPORTED_INSTALL");
  assert.match(linked.error.hint, /linked source checkout/);

  const current = await update(entry, ["--yes"]);
  assert.equal(current.status, "success", JSON.stringify(current.error));
  assert.deepEqual(current.data, {
    currentVersion,
    latestVersion: currentVersion,
    changelogUrl,
    updateAvailable: false,
    updated: false,
  });

  latest = nextVersion;
  const preview = await update(entry, []);
  assert.equal(preview.status, "preview", JSON.stringify(preview.error));
  assert.deepEqual(preview.data, {
    currentVersion,
    latestVersion: nextVersion,
    changelogUrl,
    updateAvailable: true,
  });
  const { stdout: textPreview } = await exec(process.execPath, [entry, "system", "update"], {
    cwd: dir,
    env,
  });
  assert.ok(textPreview.includes(`currentVersion: ${currentVersion}`));
  assert.ok(textPreview.includes(`latestVersion: ${nextVersion}`));
  assert.ok(textPreview.includes(`changelogUrl: ${changelogUrl}`));

  const dryRun = await update(entry, ["--yes", "--dry-run"]);
  assert.equal(dryRun.status, "preview");
  assert.deepEqual(dryRun.data, preview.data);
  assert.equal(downloads, 0);

  const confirmed = await update(entry, ["--yes"]);
  assert.equal(confirmed.status, "success", JSON.stringify(confirmed.error));
  assert.equal(confirmed.data.updated, true);
  assert.equal(confirmed.data.changelogUrl, changelogUrl);
  const { stdout: installedOutput } = await exec(process.execPath, [join(installed, "bin.js")]);
  assert.equal(installedOutput.trim(), nextVersion);
  assert.equal(downloads, 1);
});

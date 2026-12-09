import { access, mkdir, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cacheDir = resolve(rootDir, ".offline-npm-cache");
const outputDir = resolve(rootDir, "offline");
const archiveName = "leap-cli-build-deps-0.1.0.tar.gz";
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const tarCommand = process.platform === "win32" ? "tar.exe" : "tar";

function run(command, args, label) {
  const result = spawnSync(command, args, {
    cwd: rootDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    throw new Error(`${label}失败：${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${label}失败，退出码：${result.status ?? "unknown"}`);
  }
}

try {
  await rm(cacheDir, { recursive: true, force: true });
  await mkdir(cacheDir, { recursive: true });
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  // Resolve and lock every production and development dependency.
  run(
    npmCommand,
    [
      "install",
      "--package-lock-only",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--cache",
      cacheDir,
    ],
    "生成 package-lock.json",
  );

  await access(resolve(rootDir, "package-lock.json"));

  // Populate the dedicated npm cache with all packages from the lockfile.
  run(
    npmCommand,
    ["ci", "--no-audit", "--no-fund", "--cache", cacheDir],
    "下载并缓存完整依赖",
  );

  // Prove that a clean install works without registry access.
  await rm(resolve(rootDir, "node_modules"), { recursive: true, force: true });
  run(
    npmCommand,
    ["ci", "--offline", "--no-audit", "--no-fund", "--cache", cacheDir],
    "验证完全离线安装",
  );

  // Verify the source project still compiles and passes its tests using the offline install.
  run(npmCommand, ["run", "check"], "离线构建与测试");

  run(
    tarCommand,
    [
      "-czf",
      `offline/${archiveName}`,
      "package-lock.json",
      ".offline-npm-cache",
    ],
    "生成离线依赖压缩包",
  );

  console.log(`离线构建依赖包已生成：offline/${archiveName}`);
  console.log("内容包含 package-lock.json、全部生产依赖、开发依赖及其传递依赖。");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

import { access, mkdir, readdir, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(rootDir, "offline");
const runtimeDependencies = ["commander", "zod"];

const missingDependencies = [];
for (const dependency of runtimeDependencies) {
  try {
    await access(resolve(rootDir, "node_modules", dependency, "package.json"));
  } catch {
    missingDependencies.push(dependency);
  }
}

if (missingDependencies.length > 0) {
  console.error(
    `缺少运行时依赖：${missingDependencies.join(", ")}。请先在联网环境执行 npm install。`,
  );
  process.exit(1);
}

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const result = spawnSync(
  npmCommand,
  ["pack", "--pack-destination", outputDir],
  {
    cwd: rootDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  },
);

if (result.error) {
  console.error(`执行 npm pack 失败：${result.error.message}`);
  process.exit(1);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const archives = (await readdir(outputDir)).filter((name) => name.endsWith(".tgz"));
if (archives.length !== 1) {
  console.error(`预期生成一个 npm 压缩包，实际找到 ${archives.length} 个。`);
  process.exit(1);
}

console.log(`离线安装包已生成：offline/${archives[0]}`);

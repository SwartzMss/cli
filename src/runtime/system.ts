import { readFile } from "node:fs/promises";

export interface SystemRuntimeStatus {
  application: string;
  version: string;
  nodeVersion: string;
  platform: string;
  architecture: string;
  uptimeSeconds: number;
  checkedAt: string;
}

async function readPackageVersion(): Promise<string> {
  try {
    const content = await readFile(
      new URL("../../package.json", import.meta.url),
      "utf8",
    );
    const packageInfo = JSON.parse(content) as { version?: string };
    return packageInfo.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** Read information about the local CLI process and its Node.js runtime. */
export async function readRuntimeStatus(): Promise<SystemRuntimeStatus> {
  return {
    application: "engineer-cli",
    version: await readPackageVersion(),
    nodeVersion: process.version,
    platform: process.platform,
    architecture: process.arch,
    uptimeSeconds: Math.floor(process.uptime()),
    checkedAt: new Date().toISOString(),
  };
}

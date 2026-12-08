import { readFile } from "node:fs/promises";
import { z } from "zod";
import { CliError } from "../../utils/errors.js";

const SystemStatusSchema = z.object({
  application: z.string(),
  version: z.string(),
  nodeVersion: z.string(),
  platform: z.string(),
  architecture: z.string(),
  uptimeSeconds: z.number().int().nonnegative(),
  checkedAt: z.string().datetime(),
});

export type SystemStatus = z.infer<typeof SystemStatusSchema>;

async function readPackageVersion(): Promise<string> {
  try {
    const content = await readFile(
      new URL("../../../package.json", import.meta.url),
      "utf8",
    );
    const packageInfo = JSON.parse(content) as { version?: string };
    return packageInfo.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * Local runtime adapter for the initial example. It validates the same
 * boundary contract without inventing an external service endpoint.
 */
export async function readRuntimeStatus(): Promise<SystemStatus> {
  const candidate = {
    application: "swartz-cli",
    version: await readPackageVersion(),
    nodeVersion: process.version,
    platform: process.platform,
    architecture: process.arch,
    uptimeSeconds: Math.floor(process.uptime()),
    checkedAt: new Date().toISOString(),
  };

  const parsed = SystemStatusSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new CliError(
      "API_RESPONSE_INVALID",
      "The system status adapter returned an invalid response.",
      {
        hint: "Check the system status schema and its adapter implementation.",
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    );
  }

  return parsed.data;
}

import { randomUUID } from "node:crypto";
import {
  mkdir,
  lstat,
  readFile,
  readdir,
  realpath,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { CliError } from "../../../utils/errors.js";
import type { ElfFileMetadata } from "../elf/inspect.js";

export interface AnalysisSettings {
  readonly gdbPath: string;
  readonly gdbVersion: string;
  readonly gdbTimeoutMs: number;
  readonly sysroot?: string;
  readonly solibSearchPath?: readonly string[];
  readonly sourceRoot?: string;
}

export interface AnalysisManifest {
  readonly schemaVersion: 1;
  readonly analysisId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly core: ElfFileMetadata;
  readonly executable: ElfFileMetadata;
  readonly settings: AnalysisSettings;
}

const SESSION_ID_PATTERN = /^core-[a-f0-9]{12}$/;
const EVIDENCE_FILE_PATTERN = /^[a-z0-9][a-z0-9-]{0,80}\.json$/;

export function getAnalysisSessionRoot(): string {
  const configured = process.env.ENGINEER_CLI_DEBUG_DIR || process.env.LEAP_CLI_DEBUG_DIR;
  return configured
    ? resolve(configured, "sessions")
    : join(homedir(), ".local", "state", "engineer-cli", "debug", "sessions");
}

function getSessionDirectory(analysisId: string): string {
  if (!SESSION_ID_PATTERN.test(analysisId)) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "The Analysis ID has an invalid format.",
      {
        hint: "Copy the Analysis ID returned by debug core analyze.",
        exitCode: 2,
      },
    );
  }
  return join(getAnalysisSessionRoot(), analysisId);
}

async function atomicWrite(path: string, content: string): Promise<void> {
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, content, {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporaryPath, path);
  } catch {
    await unlink(temporaryPath).catch(() => undefined);
    throw new CliError(
      "ANALYSIS_SESSION_WRITE_FAILED",
      "Failed to persist local Core analysis data.",
      {
        hint: "Check the local Debug state directory permissions and available disk space.",
        retryable: true,
      },
    );
  }
}

export async function createAnalysisSession(
  input: Omit<AnalysisManifest, "schemaVersion" | "analysisId" | "createdAt" | "updatedAt">,
): Promise<AnalysisManifest> {
  const analysisId = `core-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const now = new Date().toISOString();
  const manifest: AnalysisManifest = {
    schemaVersion: 1,
    analysisId,
    createdAt: now,
    updatedAt: now,
    ...input,
  };

  const directory = getSessionDirectory(analysisId);
  try {
    await mkdir(join(directory, "evidence"), { recursive: true, mode: 0o700 });
    await mkdir(join(directory, "exports"), { recursive: true, mode: 0o700 });
  } catch {
    throw new CliError(
      "ANALYSIS_SESSION_WRITE_FAILED",
      "Failed to create the local Core analysis session.",
      {
        hint: "Check the local Debug state directory permissions and available disk space.",
        retryable: true,
      },
    );
  }

  await atomicWrite(
    join(directory, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return manifest;
}

export async function readAnalysisSession(
  analysisId: string,
): Promise<AnalysisManifest> {
  const directory = getSessionDirectory(analysisId);
  let value: unknown;
  try {
    value = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  } catch (error) {
    const code = error !== null && typeof error === "object" && "code" in error
      ? error.code
      : undefined;
    if (code === "ENOENT") {
      throw new CliError(
        "ANALYSIS_NOT_FOUND",
        "The requested Core analysis session does not exist.",
        {
          hint: "Run debug core analyze to create a new Analysis Session.",
          exitCode: 2,
          details: { analysisId },
        },
      );
    }
    throw new CliError(
      "ANALYSIS_SESSION_CORRUPTED",
      "The local Core analysis session manifest cannot be read.",
      {
        hint: "Remove the damaged session directory and run debug core analyze again.",
        details: { analysisId },
      },
    );
  }

  const record = value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
  const isRecord = (item: unknown): item is Record<string, unknown> =>
    item !== null && typeof item === "object" && !Array.isArray(item);

  if (
    !record ||
    record.schemaVersion !== 1 ||
    record.analysisId !== analysisId ||
    !isRecord(record.core) ||
    !isRecord(record.executable) ||
    !isRecord(record.settings) ||
    typeof record.core.path !== "string" ||
    typeof record.executable.path !== "string" ||
    typeof record.settings.gdbPath !== "string" ||
    typeof record.settings.gdbVersion !== "string" ||
    typeof record.settings.gdbTimeoutMs !== "number" ||
    record.settings.gdbTimeoutMs < 1000 ||
    record.settings.gdbTimeoutMs > 300_000 ||
    typeof record.core.size !== "number" ||
    typeof record.core.mtimeMs !== "number" ||
    typeof record.core.device !== "number" ||
    typeof record.core.inode !== "number" ||
    typeof record.executable.size !== "number" ||
    typeof record.executable.mtimeMs !== "number" ||
    typeof record.executable.device !== "number" ||
    typeof record.executable.inode !== "number"
  ) {
    throw new CliError(
      "ANALYSIS_SESSION_CORRUPTED",
      "The local Core analysis session manifest has an unsupported or invalid structure.",
      {
        hint: "Remove the damaged session directory and run debug core analyze again.",
        details: { analysisId },
      },
    );
  }

  return value as AnalysisManifest;
}

export async function assertAnalysisInputsUnchanged(
  manifest: AnalysisManifest,
): Promise<void> {
  const files = [
    { label: "Core", expected: manifest.core },
    { label: "Executable", expected: manifest.executable },
  ];

  for (const file of files) {
    let currentPath: string;
    try {
      currentPath = await realpath(file.expected.path);
    } catch {
      throw new CliError(
        "ANALYSIS_INPUT_CHANGED",
        `The ${file.label.toLowerCase()} file used by this analysis is no longer available.`,
        {
          hint: "Restore the original input file or create a new Analysis Session.",
          details: { analysisId: manifest.analysisId, path: file.expected.path },
          exitCode: 2,
        },
      );
    }

    const current = await stat(currentPath).catch(() => undefined);
    if (
      !current?.isFile() ||
      currentPath !== file.expected.path ||
      current.size !== file.expected.size ||
      current.mtimeMs !== file.expected.mtimeMs ||
      Number(current.dev) !== file.expected.device ||
      Number(current.ino) !== file.expected.inode
    ) {
      throw new CliError(
        "ANALYSIS_INPUT_CHANGED",
        `The ${file.label.toLowerCase()} file has changed since this analysis session was created.`,
        {
          hint: "Run debug core analyze again with the matching Core and executable files.",
          details: { analysisId: manifest.analysisId, path: file.expected.path },
          exitCode: 2,
        },
      );
    }
  }
}

export async function writeSessionEvidence(
  analysisId: string,
  fileName: string,
  value: unknown,
): Promise<void> {
  if (!EVIDENCE_FILE_PATTERN.test(fileName)) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "The requested evidence file name is invalid.",
      { hint: "Use a predefined evidence name.", exitCode: 2 },
    );
  }

  const directory = getSessionDirectory(analysisId);
  await readAnalysisSession(analysisId);
  await atomicWrite(
    join(directory, "evidence", fileName),
    `${JSON.stringify(value, null, 2)}\n`,
  );
}

export async function readSessionEvidence(
  analysisId: string,
  fileName: string,
): Promise<unknown> {
  if (!EVIDENCE_FILE_PATTERN.test(fileName)) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "The requested evidence file name is invalid.",
      { hint: "Use a predefined evidence name.", exitCode: 2 },
    );
  }

  const directory = getSessionDirectory(analysisId);
  const path = join(directory, "evidence", fileName);
  try {
    const fileStat = await lstat(path);
    if (!fileStat.isFile()) {
      throw new CliError(
        "ANALYSIS_EVIDENCE_CORRUPTED",
        "An evidence entry is not a regular file.",
        {
          hint: "Remove the invalid evidence entry and re-run the corresponding analysis command.",
          details: { analysisId, fileName },
        },
      );
    }
    return JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch (error) {
    const code = error !== null && typeof error === "object" && "code" in error
      ? error.code
      : undefined;
    if (code === "ENOENT") return undefined;
    throw new CliError(
      "ANALYSIS_EVIDENCE_CORRUPTED",
      "An evidence record in the local Core analysis session cannot be read.",
      {
        hint: "Re-run the corresponding analysis command to regenerate the evidence.",
        details: { analysisId, fileName },
      },
    );
  }
}

export async function listSessionEvidence(
  analysisId: string,
): Promise<readonly { name: string; data: unknown }[]> {
  const directory = getSessionDirectory(analysisId);
  await readAnalysisSession(analysisId);
  let names: string[];
  try {
    const entries = await readdir(join(directory, "evidence"), { withFileTypes: true });
    names = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch {
    throw new CliError(
      "ANALYSIS_EVIDENCE_READ_FAILED",
      "Failed to list the evidence stored for this Core analysis.",
      { hint: "Check the local Debug state directory permissions." },
    );
  }

  const evidence: { name: string; data: unknown }[] = [];
  for (const name of names.filter((entry) => EVIDENCE_FILE_PATTERN.test(entry)).sort()) {
    evidence.push({ name, data: await readSessionEvidence(analysisId, name) });
  }
  return evidence;
}

export async function writeSessionExport(
  analysisId: string,
  fileName: string,
  content: string,
): Promise<string> {
  if (!/^[a-z0-9][a-z0-9-]{0,80}\.(json|md)$/.test(fileName)) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "The export file name is invalid.",
      { hint: "Use a simple .json or .md file name.", exitCode: 2 },
    );
  }
  const directory = getSessionDirectory(analysisId);
  await readAnalysisSession(analysisId);
  const path = join(directory, "exports", fileName);
  await atomicWrite(path, content);
  return path;
}

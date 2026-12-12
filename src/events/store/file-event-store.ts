import type { Dirent } from "node:fs";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { CliError } from "../../utils/errors.js";
import type { AgentNotificationEvent } from "../trae-notification.js";

export function getEventStoreDirectory(): string {
  const configuredDirectory = process.env.ENGINEER_CLI_EVENT_DIR || process.env.LEAP_CLI_EVENT_DIR;

  return configuredDirectory
    ? resolve(configuredDirectory)
    : join(homedir(), ".engineer-cli", "events");
}

export async function persistEvent(
  event: AgentNotificationEvent,
): Promise<void> {
  const directory = getEventStoreDirectory();
  const fileName = String(Date.parse(event.receivedAt)) + "-" + event.id + ".json";
  const targetPath = join(directory, fileName);
  const temporaryPath = targetPath + "." + process.pid + ".tmp";

  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(
      temporaryPath,
      JSON.stringify(event) + "\n",
      {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600,
      },
    );
    await rename(temporaryPath, targetPath);
  } catch {
    await unlink(temporaryPath).catch(() => undefined);

    throw new CliError(
      "EVENT_STORE_WRITE_FAILED",
      "Failed to persist the Hook event to the local event store.",
      {
        hint: "Check the event directory's write permissions and available disk space. The event was not acknowledged.",
        retryable: true,
      },
    );
  }
}

export async function listStoredEvents(
  limit: number,
): Promise<AgentNotificationEvent[]> {
  const directory = getEventStoreDirectory();
  let entries: Dirent[];

  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return [];
    }

    throw new CliError(
      "EVENT_STORE_READ_FAILED",
      "Failed to read the local event store.",
      {
        hint: "Check that the event directory is accessible.",
        retryable: true,
      },
    );
  }

  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort((left, right) => right.localeCompare(left))
    .slice(0, limit);

  const events: AgentNotificationEvent[] = [];

  for (const fileName of files) {
    try {
      const content = await readFile(join(directory, fileName), "utf8");
      events.push(JSON.parse(content) as AgentNotificationEvent);
    } catch {
      throw new CliError(
        "EVENT_STORE_CORRUPTED",
        "An event record in the local event store cannot be read.",
        {
          hint: "Inspect or remove the invalid event record before retrying.",
          details: { fileName },
        },
      );
    }
  }

  return events;
}

import {
  getEventStoreDirectory,
  listStoredEvents,
} from "../../../events/store/file-event-store.js";
import { CliError } from "../../../utils/errors.js";

export async function handleList(limitValue: string) {
  const limit = Number(limitValue);

  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new CliError(
      "INVALID_ARGUMENTS",
      "The event list limit must be an integer between 1 and 100.",
      {
        hint: "Use --limit with a value from 1 to 100.",
        exitCode: 2,
      },
    );
  }

  const events = await listStoredEvents(limit);

  return {
    count: events.length,
    storageDirectory: getEventStoreDirectory(),
    events,
  };
}

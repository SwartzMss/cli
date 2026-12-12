import { normalizeTraeNotification } from "../../../events/trae-notification.js";
import { readStdinJson } from "../../../events/stdin.js";
import { persistEvent } from "../../../events/store/file-event-store.js";
import { CliError } from "../../../utils/errors.js";

export async function handleIngest(source: string) {
  if (source !== "trae-hook") {
    throw new CliError(
      "EVENT_SOURCE_UNSUPPORTED",
      "The requested event source is not supported.",
      {
        hint: "The first event source is trae-hook.",
        details: { source },
        exitCode: 2,
      },
    );
  }

  const payload = await readStdinJson();
  const event = normalizeTraeNotification(payload);
  await persistEvent(event);

  return {
    accepted: true,
    eventId: event.id,
    source: event.source,
    eventType: event.type,
    notificationType: event.notificationType,
    receivedAt: event.receivedAt,
  };
}

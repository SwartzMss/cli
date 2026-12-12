import { randomUUID } from "node:crypto";
import { z } from "zod";
import { CliError } from "../utils/errors.js";

export const TraeNotificationTypeSchema = z.enum([
  "idle_prompt",
  "permission_prompt",
  "document_review",
  "ask_user_question",
  "browser_interaction",
]);

export const TraeNotificationHookSchema = z.object({
  session_id: z.string().trim().min(1),
  hook_event_name: z.literal("Notification"),
  notification_type: TraeNotificationTypeSchema,
  message: z.string(),
  cwd: z.string().optional(),
  workspace_roots: z.array(z.string()).optional(),
  tool_use_id: z.string().optional(),
}).passthrough();

export type TraeNotificationType = z.infer<
  typeof TraeNotificationTypeSchema
>;

export interface AgentNotificationEvent {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly source: "trae";
  readonly type: "agent.notification";
  readonly receivedAt: string;
  readonly sessionId: string;
  readonly notificationType: TraeNotificationType;
  readonly message: string;
  readonly cwd?: string;
  readonly workspaceRoots?: readonly string[];
  readonly toolUseId?: string;
}

export function normalizeTraeNotification(
  value: unknown,
): AgentNotificationEvent {
  const parsed = TraeNotificationHookSchema.safeParse(value);

  if (!parsed.success) {
    throw new CliError(
      "EVENT_PAYLOAD_INVALID",
      "Input is not a valid TRAE Notification Hook payload.",
      {
        hint: "Pass the JSON object emitted by TRAE's Notification Hook through stdin.",
        details: {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        exitCode: 2,
      },
    );
  }

  const payload = parsed.data;

  return {
    schemaVersion: 1,
    id: randomUUID(),
    source: "trae",
    type: "agent.notification",
    receivedAt: new Date().toISOString(),
    sessionId: payload.session_id,
    notificationType: payload.notification_type,
    message: payload.message,
    ...(payload.cwd !== undefined ? { cwd: payload.cwd } : {}),
    ...(payload.workspace_roots !== undefined
      ? { workspaceRoots: payload.workspace_roots }
      : {}),
    ...(payload.tool_use_id !== undefined
      ? { toolUseId: payload.tool_use_id }
      : {}),
  };
}

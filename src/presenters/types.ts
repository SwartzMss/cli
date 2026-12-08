import type { OutputMode } from "../cli/context.js";
import type { CliErrorPayload } from "../utils/errors.js";

export interface ResultContext {
  requestId: string;
  command: string;
  mode: OutputMode;
}

export interface ResultEnvelope<T = unknown> {
  status: "success" | "preview" | "error";
  data: T | null;
  error: CliErrorPayload | null;
  context: ResultContext;
}

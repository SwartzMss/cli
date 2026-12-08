import type { CliErrorPayload } from "../utils/errors.js";

function renderValue(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function formatTextSuccess(
  data: unknown,
  status: "success" | "preview" = "success",
): string {
  const heading = status === "preview" ? "Preview" : "Success";

  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return `${heading}\n${renderValue(data)}`;
  }

  const lines = Object.entries(data as Record<string, unknown>).map(
    ([key, value]) => `${key}: ${renderValue(value)}`,
  );

  return [heading, ...lines].join("\n");
}

export function formatTextError(error: CliErrorPayload): string {
  const lines = [`Error [${error.code}]: ${error.message}`];
  if (error.hint) lines.push(`How to fix: ${error.hint}`);
  if (error.authCommand) lines.push(`Authentication: ${error.authCommand}`);
  return lines.join("\n");
}

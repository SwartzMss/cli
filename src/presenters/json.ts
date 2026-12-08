import type { ResultEnvelope } from "./types.js";

export function formatJsonEnvelope(envelope: ResultEnvelope): string {
  // stdout contains exactly one compact machine-readable record.
  return JSON.stringify(envelope);
}

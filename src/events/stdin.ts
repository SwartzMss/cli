import { CliError } from "../utils/errors.js";

const MAX_STDIN_BYTES = 64 * 1024;

export async function readStdinJson(): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.byteLength;

    if (totalBytes > MAX_STDIN_BYTES) {
      throw new CliError(
        "EVENT_INPUT_TOO_LARGE",
        "The Hook payload exceeds the 64 KiB input limit.",
        {
          hint: "Send only the TRAE Notification Hook payload; do not pipe unrelated data.",
          exitCode: 2,
        },
      );
    }

    chunks.push(buffer);
  }

  const input = Buffer.concat(chunks)
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .trim();

  if (!input) {
    throw new CliError(
      "EVENT_INPUT_REQUIRED",
      "No Hook payload was received on stdin.",
      {
        hint: "Configure TRAE Notification Hook to pass its JSON payload to engineer-cli event ingest.",
        exitCode: 2,
      },
    );
  }

  try {
    return JSON.parse(input) as unknown;
  } catch {
    throw new CliError(
      "EVENT_INPUT_INVALID_JSON",
      "The stdin payload is not valid JSON.",
      {
        hint: "Pass one UTF-8 JSON object from TRAE Notification Hook.",
        exitCode: 2,
      },
    );
  }
}

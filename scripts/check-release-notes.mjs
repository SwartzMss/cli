import { readFileSync } from "node:fs";

const { version, engineerReleaseNotes: notes } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
const hasText = (value) => typeof value === "string" && value.trim().length > 0;

if (!notes || notes.version !== version || !hasText(notes.reason) ||
    !Array.isArray(notes.changes) || notes.changes.length === 0 || !notes.changes.every(hasText)) {
  console.error(`Set engineerReleaseNotes.version to ${version} and fill in reason and changes in package.json before publishing.`);
  process.exitCode = 1;
}

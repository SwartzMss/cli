import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const sourceRoot = fileURLToPath(new URL("../src/", import.meta.url));

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectFiles(path));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      files.push(path);
    }
  }

  return files;
}

test("API layer does not depend on CLI context or CLI modules", async () => {
  const apiFiles = await collectFiles(join(sourceRoot, "api"));

  for (const path of apiFiles) {
    const source = await readFile(path, "utf8");
    assert.doesNotMatch(
      source,
      /\bCliContext\b|from\s+["'][^"']*\/cli\//,
      `API module must not depend on CLI context: ${path}`,
    );
  }
});

test("domain command modules defer Handler imports until command execution", async () => {
  const domainDirectory = join(sourceRoot, "cli", "commands", "domains");
  const entries = await readdir(domainDirectory, { withFileTypes: true });
  const domainFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(domainDirectory, entry.name));

  for (const path of domainFiles) {
    const source = await readFile(path, "utf8");
    assert.doesNotMatch(
      source,
      /^\s*import[\s\S]*?from\s+["'][^"']*\/handlers\//m,
      `Domain module must not statically import Handlers: ${path}`,
    );
    assert.match(
      source,
      /await import\(["'][^"']*\/handlers\//,
      `Domain module must dynamically import its Handler: ${path}`,
    );
  }
});

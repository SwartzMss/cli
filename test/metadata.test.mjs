import assert from "node:assert/strict";
import test from "node:test";
import { Command } from "commander";

import {
  getCommandMetadata,
  setCommandMetadata,
} from "../dist/cli/commands/metadata.js";

test("commands without explicit access metadata are rejected", () => {
  const command = new Command("delete");

  assert.throws(
    () => getCommandMetadata(command),
    (error) =>
      error.code === "COMMAND_METADATA_REQUIRED" &&
      /does not declare its access type/.test(error.message),
  );
});

test("commands return their explicitly declared access metadata", () => {
  const command = new Command("status");
  setCommandMetadata(command, {
    name: "system status",
    access: "read",
  });

  assert.deepEqual(getCommandMetadata(command), {
    name: "system status",
    access: "read",
  });
});

test("local commands can perform local side effects without the remote write confirmation flow", () => {
  const command = new Command("analyze");
  setCommandMetadata(command, {
    name: "debug core analyze",
    access: "local",
  });

  assert.deepEqual(getCommandMetadata(command), {
    name: "debug core analyze",
    access: "local",
  });
});

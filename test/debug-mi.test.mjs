import assert from "node:assert/strict";
import test from "node:test";
import {
  getMiArray,
  getMiObject,
  getMiString,
  parseMiRecord,
  quoteMiString,
} from "../dist/runtime/debug/gdb/mi-parser.js";

test("GDB/MI parser handles tokens, nested tuples and singleton result lists", () => {
  const record = parseMiRecord(
    '17^done,threads=[{id="1",frame={level="0",func="main",args=[{name="argc",value="1"}]}},{id="2"}],current-thread-id="1"',
  );

  assert.equal(record?.kind, "result");
  assert.equal(record?.token, 17);
  assert.equal(record?.recordClass, "done");
  assert.equal(getMiString(record?.results?.["current-thread-id"]), "1");

  const threads = getMiArray(record?.results?.threads);
  assert.equal(threads.length, 2);
  const firstThread = getMiObject(threads[0]);
  assert.equal(getMiString(firstThread?.id), "1");
  const frame = getMiObject(firstThread?.frame);
  assert.equal(getMiString(frame?.func), "main");
  const args = getMiArray(frame?.args);
  assert.equal(getMiString(getMiObject(args[0])?.name), "argc");
});

test("GDB/MI parser preserves repeated result variables in stack lists", () => {
  const record = parseMiRecord(
    '8^done,stack=[frame={level="0",func="crash"},frame={level="1",func="dispatch"}]',
  );
  const stack = getMiArray(record?.results?.stack);
  assert.equal(stack.length, 2);
  assert.equal(getMiString(getMiObject(stack[0])?.func), "crash");
  assert.equal(getMiString(getMiObject(stack[1])?.func), "dispatch");
});

test("GDB/MI parser decodes stream records and escaped C strings", () => {
  const record = parseMiRecord('~"line one\\nline two\\t\\\"quoted\\\""');
  assert.equal(record?.kind, "console");
  assert.equal(record?.stream, 'line one\nline two\t"quoted"');
});

test("GDB/MI string quoting escapes paths without shell interpretation", () => {
  assert.equal(
    quoteMiString('/tmp/a "quoted"\\folder'),
    '"/tmp/a \\"quoted\\"\\\\folder"',
  );
  assert.throws(() => quoteMiString("invalid\0path"), /cannot contain NUL/);
});

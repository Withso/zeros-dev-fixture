import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { loadTodos, nextId, saveTodos, type Todo } from "../src/store.ts";

let dir: string;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "todo-store-"));
});
after(async () => {
  await rm(dir, { recursive: true, force: true });
});

const sample: Todo[] = [
  { id: 1, text: "buy milk", done: false, createdAt: "2026-01-01T00:00:00.000Z" },
  { id: 3, text: "walk dog", done: true, createdAt: "2026-01-02T00:00:00.000Z" },
];

test("loadTodos returns [] when the file does not exist", async () => {
  assert.deepEqual(await loadTodos(join(dir, "missing.json")), []);
});

test("saveTodos then loadTodos round-trips", async () => {
  const path = join(dir, "roundtrip.json");
  await saveTodos(path, sample);
  assert.deepEqual(await loadTodos(path), sample);
  assert.ok((await readFile(path, "utf8")).endsWith("\n"));
});

test("loadTodos rejects non-array JSON", async () => {
  const path = join(dir, "object.json");
  await writeFile(path, '{"id":1}');
  await assert.rejects(loadTodos(path), /expected a JSON array/);
});

test("nextId is one past the highest id", () => {
  assert.equal(nextId([]), 1);
  assert.equal(nextId(sample), 4);
});

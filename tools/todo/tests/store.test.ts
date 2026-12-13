import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { load, resolveStorePath, save } from "../src/store.ts";
import { tempFile } from "./helpers.ts";

test("load returns empty data when the file does not exist", () => {
  assert.deepEqual(load(tempFile()), { nextId: 1, todos: [] });
});

test("load returns empty data for an empty file", () => {
  const file = tempFile();
  writeFileSync(file, "");
  assert.deepEqual(load(file), { nextId: 1, todos: [] });
});

test("save then load round-trips data", () => {
  const file = tempFile();
  const data = {
    nextId: 3,
    todos: [
      { id: 1, text: "a", done: false, createdAt: "2026-01-01T00:00:00.000Z" },
      { id: 2, text: "b", done: true, createdAt: "2026-01-02T00:00:00.000Z" },
    ],
  };
  save(file, data);
  assert.deepEqual(load(file), data);
  assert.ok(readFileSync(file, "utf8").endsWith("\n"));
});

test("save creates missing parent directories", () => {
  const file = join(tempFile("dir"), "nested", "todo.json");
  save(file, { nextId: 1, todos: [] });
  assert.deepEqual(load(file), { nextId: 1, todos: [] });
});

test("load repairs nextId that would collide with existing ids", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({ nextId: 1, todos: [{ id: 5, text: "x", done: false, createdAt: "" }] }));
  assert.equal(load(file).nextId, 6);
});

test("load throws a helpful error on invalid JSON", () => {
  const file = tempFile();
  writeFileSync(file, "{not json");
  assert.throws(() => load(file), /Could not parse/);
});

test("load throws when todos array is missing", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({ nextId: 1 }));
  assert.throws(() => load(file), /missing "todos" array/);
});

test("resolveStorePath prefers --file, then TODO_FILE, then the home default", () => {
  const env = { TODO_FILE: "/env/todos.json" };
  assert.equal(resolveStorePath({ file: "rel/todos.json", env, home: "/home/x" }), resolve("rel/todos.json"));
  assert.equal(resolveStorePath({ env, home: "/home/x" }), "/env/todos.json");
  assert.equal(resolveStorePath({ env: {}, home: "/home/x" }), join("/home/x", ".todo.json"));
});

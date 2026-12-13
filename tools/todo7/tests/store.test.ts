import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { load, resolveStorePath, save } from "../src/store.ts";
import { tempFile } from "./helpers.ts";

const sample = {
  nextId: 3,
  todos: [
    { id: 1, text: "a", done: false, tags: ["work"], due: "2026-12-15", priority: "normal", createdAt: "2026-01-01T00:00:00.000Z" },
    { id: 2, text: "b", done: true, tags: [], due: null, priority: "high", createdAt: "2026-01-02T00:00:00.000Z" },
  ],
};

test("load returns empty data when the file does not exist and does not create it", () => {
  const file = tempFile();
  assert.deepEqual(load(file), { nextId: 1, todos: [] });
  assert.equal(existsSync(file), false);
});

test("load returns empty data for an empty file", () => {
  const file = tempFile();
  writeFileSync(file, "  \n");
  assert.deepEqual(load(file), { nextId: 1, todos: [] });
});

test("save then load round-trips tags and due dates", () => {
  const file = tempFile();
  save(file, sample);
  assert.deepEqual(load(file), sample);
  assert.ok(readFileSync(file, "utf8").endsWith("\n"));
});

test("save creates missing parent directories", () => {
  const file = join(tempFile("dir"), "nested", "todos.json");
  save(file, { nextId: 1, todos: [] });
  assert.deepEqual(load(file), { nextId: 1, todos: [] });
});

test("load repairs nextId that would collide with existing ids", () => {
  const file = tempFile();
  writeFileSync(
    file,
    JSON.stringify({
      nextId: 1,
      todos: [{ id: 5, text: "x", done: false, tags: [], due: null, createdAt: "" }],
    }),
  );
  assert.equal(load(file).nextId, 6);
});

test("load defaults missing tags and due date", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({ nextId: 2, todos: [{ id: 1, text: "x", done: false }] }));
  assert.deepEqual(load(file).todos[0].tags, []);
  assert.equal(load(file).todos[0].due, null);
  assert.equal(load(file).todos[0].priority, "normal");
});

test("load throws a helpful error on invalid JSON", () => {
  const file = tempFile();
  writeFileSync(file, "{not json");
  assert.throws(() => load(file), /Could not parse/);
});

test("load throws when todos is missing or a record is invalid", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({ nextId: 1 }));
  assert.throws(() => load(file), /missing "todos" array/);

  writeFileSync(file, JSON.stringify({ todos: [{ id: 1, text: "x", done: false, due: "2026-02-31" }] }));
  assert.throws(() => load(file), /invalid due date/);

  writeFileSync(file, JSON.stringify({ todos: [{ id: 1, text: "x", done: false, tags: ["Bad Tag"] }] }));
  assert.throws(() => load(file), /invalid tags/);

  writeFileSync(file, JSON.stringify({ todos: [{ id: 1, text: "x", done: false, priority: "urgent" }] }));
  assert.throws(() => load(file), /invalid priority/);

  writeFileSync(
    file,
    JSON.stringify({
      todos: [
        { id: 1, text: "a", done: false },
        { id: 1, text: "b", done: true },
      ],
    }),
  );
  assert.throws(() => load(file), /duplicate id 1/);
});

test("resolveStorePath prefers --file, then TODO7_FILE, then the home default", () => {
  const env = { TODO7_FILE: "/env/todos.json" };
  assert.equal(resolveStorePath({ file: "rel/todos.json", env, home: "/home/x" }), resolve("rel/todos.json"));
  assert.equal(resolveStorePath({ env, home: "/home/x" }), "/env/todos.json");
  assert.equal(resolveStorePath({ env: {}, home: "/home/x" }), join("/home/x", ".todo7.json"));
});

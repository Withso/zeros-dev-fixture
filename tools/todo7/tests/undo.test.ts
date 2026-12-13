import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { backupPath, load, save, type Todo } from "../src/store.ts";
import { tempFile } from "./helpers.ts";

function todo(partial: Pick<Todo, "id" | "text"> & Partial<Todo>): Todo {
  return {
    done: false,
    tags: [],
    due: null,
    priority: "normal",
    createdAt: "2026-12-06T00:00:00.000Z",
    ...partial,
  };
}

test("undo reverts only the last save and then has nothing left to undo", () => {
  const file = tempFile();
  assert.equal(run(["undo"], file).code, 1);
  assert.match(run(["undo"], file).stderr, /Nothing to undo/);
  assert.equal(existsSync(file), false);
  assert.equal(existsSync(backupPath(file)), false);

  assert.equal(run(["add", "first"], file).code, 0);
  assert.equal(existsSync(backupPath(file)), true);
  assert.equal(run(["add", "second", "--priority", "high"], file).stdout, "Added #2: second priority high");
  const afterSecond = readFileSync(file, "utf8");
  assert.equal(run(["undo"], file).stdout, "Undid the last change.");
  assert.deepEqual(
    load(file).todos.map((item) => item.text),
    ["first"],
  );
  assert.equal(load(file).todos[0].priority, "normal");
  assert.equal(existsSync(backupPath(file)), false);
  assert.notEqual(readFileSync(file, "utf8"), afterSecond);

  const again = run(["undo"], file);
  assert.equal(again.code, 1);
  assert.match(again.stderr, /Nothing to undo/);
  assert.deepEqual(
    load(file).todos.map((item) => item.text),
    ["first"],
  );
});

test("undo of the first save deletes the store", () => {
  const file = tempFile();
  run(["add", "only"], file);
  assert.equal(run(["--verbose", "undo"], file).stdout, `Undid the last change.\nstore: ${file}`);
  assert.equal(existsSync(file), false);
  assert.equal(existsSync(backupPath(file)), false);
  assert.equal(run(["list"], file).stdout, "No todos.");
});

test("undo restores edit, remove, and clear-done without stacking backups", () => {
  const file = tempFile();
  save(file, {
    nextId: 4,
    todos: [
      todo({ id: 1, text: "keep", tags: ["work"] }),
      todo({ id: 2, text: "drop", done: true }),
      todo({ id: 3, text: "edit me", priority: "low" }),
    ],
  });
  const original = readFileSync(file, "utf8");

  run(["edit", "3", "--priority", "high", "--tag", "home"], file);
  run(["undo"], file);
  assert.equal(readFileSync(file, "utf8"), original);
  assert.equal(existsSync(backupPath(file)), false);

  run(["remove", "2"], file);
  assert.equal(run(["undo"], file).code, 0);
  assert.equal(readFileSync(file, "utf8"), original);

  run(["done", "1"], file);
  run(["clear-done"], file);
  assert.deepEqual(
    load(file).todos.map((item) => item.id),
    [3],
  );
  run(["undo"], file);
  assert.equal(load(file).todos[0].done, true);
  assert.deepEqual(
    load(file).todos.map((item) => item.id),
    [1, 2, 3],
  );
  assert.equal(existsSync(backupPath(file)), false);
});

test("failed commands do not replace the backup, and undo rejects arguments", () => {
  const file = tempFile();
  run(["add", "keep"], file);
  const store = readFileSync(file, "utf8");
  const bak = readFileSync(backupPath(file));

  assert.equal(run(["edit", "1"], file).code, 2);
  assert.equal(run(["add", "   "], file).code, 2);
  assert.equal(run(["list"], file).code, 0);
  assert.equal(readFileSync(file, "utf8"), store);
  assert.deepEqual(readFileSync(backupPath(file)), bak);

  const rejected = run(["undo", "1"], file);
  assert.equal(rejected.code, 2);
  assert.match(rejected.stderr, /undo does not take positional arguments/);
  assert.equal(readFileSync(file, "utf8"), store);
  assert.deepEqual(readFileSync(backupPath(file)), bak);

  assert.equal(run(["undo"], file).stdout, "Undid the last change.");
  assert.equal(existsSync(file), false);
});

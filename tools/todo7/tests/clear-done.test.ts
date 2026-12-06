import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { load, save, type Todo } from "../src/store.ts";
import { tempFile } from "./helpers.ts";

function todo(partial: Pick<Todo, "id" | "text"> & Partial<Todo>): Todo {
  return {
    done: false,
    tags: [],
    due: null,
    createdAt: "2026-12-06T00:00:00.000Z",
    priority: "normal",
    ...partial,
  };
}

test("clear-done removes only completed todos and does not reuse their ids", () => {
  const file = tempFile();
  const pending = todo({ id: 2, text: "keep", tags: ["work"], due: "2026-12-20" });
  const doneA = todo({ id: 1, text: "finished", done: true, tags: ["old"] });
  const doneB = todo({ id: 4, text: "also done", done: true, due: "2026-01-01" });
  save(file, { nextId: 8, todos: [doneA, pending, doneB] });

  assert.equal(run(["clear-done"], file).stdout, "Cleared 2 completed todos.");
  assert.deepEqual(load(file), { nextId: 8, todos: [pending] });
  assert.equal(run(["add", "next"], file).stdout, "Added #8: next");
  assert.deepEqual(
    load(file).todos.map((item) => item.id),
    [2, 8],
  );

  const one = tempFile();
  save(one, { nextId: 3, todos: [todo({ id: 1, text: "only", done: true }), todo({ id: 2, text: "stay" })] });
  assert.equal(run(["clear-done"], one).stdout, "Cleared 1 completed todo.");
  assert.deepEqual(load(one).todos.map((item) => item.text), ["stay"]);
  assert.equal(load(one).nextId, 3);
});

test("clear-done leaves a store with no completed todos untouched", () => {
  const missing = tempFile();
  assert.deepEqual(run(["clear-done"], missing), {
    code: 0,
    stdout: "Cleared 0 completed todos.",
    stderr: "",
  });
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  const raw = `${JSON.stringify({
    owner: "ada",
    nextId: 2,
    todos: [todo({ id: 1, text: "open", tags: ["work"] })],
  }, null, 2)}\n`;
  writeFileSync(file, raw);
  assert.equal(run(["clear-done"], file).stdout, "Cleared 0 completed todos.");
  assert.equal(readFileSync(file, "utf8"), raw);

  const verbose = run(["--verbose", "clear-done"], file);
  assert.equal(verbose.stdout, `Cleared 0 completed todos.\nstore: ${file}`);
  assert.equal(readFileSync(file, "utf8"), raw);
});

test("clear-done rejects arguments and does not rewrite a corrupt store", () => {
  const file = tempFile();
  save(file, { nextId: 3, todos: [todo({ id: 1, text: "done", done: true }), todo({ id: 2, text: "open" })] });
  const before = readFileSync(file, "utf8");
  const extra = run(["clear-done", "1"], file);
  assert.equal(extra.code, 2);
  assert.match(extra.stderr, /clear-done does not take positional arguments/);
  assert.match(run(["clear-done", "--force"], file).stderr, /unknown option "--force"/);
  assert.equal(readFileSync(file, "utf8"), before);

  const verbose = run(["clear-done", "--verbose"], file);
  assert.equal(verbose.code, 0, verbose.stderr);
  assert.equal(verbose.stdout, `Cleared 1 completed todo.\n#1: done\nstore: ${file}`);
  assert.deepEqual(load(file).todos.map((item) => item.text), ["open"]);

  const broken = tempFile();
  writeFileSync(broken, "{not json");
  const result = run(["clear-done"], broken);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Could not parse/);
  assert.equal(readFileSync(broken, "utf8"), "{not json");
});

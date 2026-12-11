import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { formatTodoTable } from "../src/format.ts";
import { load, save, type Todo } from "../src/store.ts";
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

test("add and edit set priority and leave the other fields alone", () => {
  const file = tempFile();
  assert.equal(run(["add", "Ship report", "--tag", "work", "--due", "2026-12-15"], file).stdout, "Added #1: Ship report [work] due 2026-12-15");
  assert.equal(load(file).todos[0].priority, "normal");
  assert.equal(run(["add", "Rush", "--priority", "HIGH"], file).stdout, "Added #2: Rush priority high");
  assert.equal(run(["add", "Later", "--priority=low"], file).stdout, "Added #3: Later priority low");

  const before = load(file).todos[0];
  assert.equal(run(["edit", "1", "--priority", "high"], file).stdout, "Updated #1: Ship report [work] due 2026-12-15 priority high");
  const edited = load(file).todos[0];
  assert.equal(edited.priority, "high");
  assert.equal(edited.text, before.text);
  assert.deepEqual(edited.tags, before.tags);
  assert.equal(edited.due, before.due);
  assert.equal(edited.done, before.done);
  assert.equal(edited.createdAt, before.createdAt);
  assert.equal(load(file).todos[1].priority, "high");
  assert.equal(load(file).todos[2].priority, "low");
});

test("list filters and sorts by priority without rewriting the store", () => {
  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "first high", priority: "high", tags: ["work"] }),
    todo({ id: 2, text: "low one", priority: "low", tags: ["home"] }),
    todo({ id: 3, text: "second high", priority: "high", tags: ["home"] }),
    todo({ id: 4, text: "normal one", priority: "normal", tags: ["work"] }),
  ];
  save(file, { nextId: 5, todos: rows });
  const before = readFileSync(file, "utf8");
  assert.equal(run(["list", "--priority", "high"], file).stdout, formatTodoTable([rows[0], rows[2]]));
  assert.equal(run(["list", "--priority", "high", "--tag", "work"], file).stdout, formatTodoTable([rows[0]]));
  assert.equal(
    run(["list", "--sort", "priority"], file).stdout,
    formatTodoTable([rows[0], rows[2], rows[3], rows[1]]),
  );
  assert.equal(run(["list", "--sort=priority", "--priority", "low"], file).stdout, formatTodoTable([rows[1]]));
  assert.equal(readFileSync(file, "utf8"), before);
});

test("priority arguments are validated before the store is read", () => {
  const file = tempFile();
  save(file, { nextId: 2, todos: [todo({ id: 1, text: "keep" })] });
  const before = readFileSync(file, "utf8");
  const cases: Array<[string[], RegExp]> = [
    [["add", "x", "--priority", "urgent"], /--priority must be low, normal, or high; got "urgent"/],
    [["add", "x", "--priority", " high"], /got " high"/],
    [["edit", "1", "--priority", "nope"], /--priority must be low, normal, or high/],
    [["list", "--priority", "medium"], /--priority must be low, normal, or high/],
    [["list", "--sort", "name"], /--sort must be priority; got "name"/],
    [["list", "--priority", "high", "--priority", "low"], /--priority was given more than once/],
  ];
  for (const [args, pattern] of cases) {
    const result = run(args, file);
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, pattern);
    assert.equal(readFileSync(file, "utf8"), before);
  }
  const missing = tempFile();
  const rejected = run(["add", "Nope", "--priority", "urgent"], missing);
  assert.equal(rejected.code, 2);
  assert.equal(existsSync(missing), false);
});

test("an old store without priority is read as normal and gains the field on the next save", () => {
  const file = tempFile();
  const raw = `${JSON.stringify({
    nextId: 2,
    todos: [{ id: 1, text: "legacy", done: false, tags: ["work"], due: null, createdAt: "2026-12-06T00:00:00.000Z" }],
  }, null, 2)}\n`;
  writeFileSync(file, raw);
  assert.equal(load(file).todos[0].priority, "normal");
  assert.equal(run(["list"], file).code, 0);
  assert.match(run(["list"], file).stdout, /normal/);
  assert.equal(readFileSync(file, "utf8"), raw);

  assert.equal(run(["edit", "1", "--priority", "low"], file).stdout, "Updated #1: legacy [work] priority low");
  assert.equal(load(file).todos[0].priority, "low");
  assert.notEqual(readFileSync(file, "utf8"), raw);

  const exported = run(["export"], file);
  assert.match(exported.stdout, /^text,done,tags,due,priority\n/);
  assert.match(exported.stdout, /legacy,false,work,,low$/);
});

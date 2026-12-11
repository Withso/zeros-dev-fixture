import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { formatTodoTable } from "../src/format.ts";
import { load, save, type Todo } from "../src/store.ts";
import { tempFile } from "../tests/helpers.ts";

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

test("omitted and explicit normal priorities default to normal", () => {
  const file = tempFile();
  assert.equal(run(["add", "Plain"], file).stdout, "Added #1: Plain");
  assert.equal(run(["add", "Also plain", "--priority", "normal"], file).stdout, "Added #2: Also plain");
  assert.equal(run(["add", "Shouted", "--priority", "NORMAL"], file).stdout, "Added #3: Shouted");
  assert.deepEqual(
    load(file).todos.map((item) => item.priority),
    ["normal", "normal", "normal"],
  );
  assert.equal(run(["edit", "1", "--priority", "high"], file).stdout, "Updated #1: Plain priority high");
  assert.equal(run(["edit", "1", "--priority", "normal"], file).stdout, "Updated #1: Plain");
  assert.equal(load(file).todos[0].priority, "normal");
});

test("invalid priority values are rejected before the store changes", () => {
  const file = tempFile();
  run(["add", "keep"], file);
  const before = readFileSync(file, "utf8");
  for (const args of [
    ["add", "x", "--priority", "urgent"],
    ["add", "x", "--priority", " high"],
    ["edit", "1", "--priority", "nope"],
    ["list", "--priority", "medium"],
    ["list", "--priority="],
    ["add", "x", "--priority"],
  ]) {
    const result = run(args, file);
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /--priority must be low, normal, or high; got |--priority requires a value/);
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("a stored priority must already be low, normal, or high", () => {
  const file = tempFile();
  const raw = `${JSON.stringify({
    nextId: 2,
    todos: [{ id: 1, text: "bad", done: false, tags: [], due: null, priority: "HIGH", createdAt: "" }],
  })}\n`;
  writeFileSync(file, raw);
  const result = run(["list"], file);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /has an invalid priority/);
  assert.equal(readFileSync(file, "utf8"), raw);
});

test("list --sort priority orders high, then normal, then low", () => {
  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "low", priority: "low" }),
    todo({ id: 2, text: "high", priority: "high" }),
    todo({ id: 3, text: "normal", priority: "normal" }),
  ];
  save(file, { nextId: 4, todos: rows });
  const before = readFileSync(file, "utf8");
  assert.equal(
    run(["list", "--sort", "priority"], file).stdout,
    formatTodoTable([rows[1], rows[2], rows[0]]),
  );
  assert.equal(run(["list", "--sort=priority", "--priority", "LOW"], file).stdout, formatTodoTable([rows[0]]));
  assert.equal(readFileSync(file, "utf8"), before);
  const bad = run(["list", "--sort", "name"], file);
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /--sort must be priority; got "name"/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("equal priorities keep their stored order", () => {
  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "high first", priority: "high" }),
    todo({ id: 2, text: "low first", priority: "low" }),
    todo({ id: 3, text: "high second", priority: "high" }),
    todo({ id: 4, text: "normal first", priority: "normal" }),
    todo({ id: 5, text: "normal second", priority: "normal" }),
  ];
  save(file, { nextId: 6, todos: rows });
  assert.equal(
    run(["list", "--sort", "priority"], file).stdout,
    formatTodoTable([rows[0], rows[2], rows[3], rows[4], rows[1]]),
  );
});

test("export and import round-trip low, normal, and high", () => {
  const source = tempFile();
  assert.equal(run(["add", "Later", "--priority", "low"], source).code, 0);
  assert.equal(run(["add", "Rush", "--priority", "HIGH"], source).code, 0);
  assert.equal(run(["add", "Plain"], source).code, 0);
  const exported = run(["export"], source);
  assert.equal(exported.stderr, "");
  assert.equal(
    exported.stdout,
    [
      "text,done,tags,due,priority",
      "Later,false,,,low",
      "Rush,false,,,high",
      "Plain,false,,,normal",
    ].join("\n"),
  );

  const csv = join(dirname(source), "priority.csv");
  writeFileSync(csv, `${exported.stdout}\n`);
  const dest = join(dirname(source), "imported.json");
  assert.equal(run(["import", csv], dest).stdout, "Imported 3 todos.");
  assert.deepEqual(
    load(dest).todos.map((item) => [item.text, item.priority]),
    [
      ["Later", "low"],
      ["Rush", "high"],
      ["Plain", "normal"],
    ],
  );
});

test("a CSV file without a priority column imports as normal", () => {
  const file = tempFile();
  const csv = join(dirname(file), "legacy.csv");
  writeFileSync(csv, "text,done,tags,due\nNote,false,home,\nRush,false,work,\n");
  assert.equal(run(["import", csv], file).stdout, "Imported 2 todos.");
  assert.deepEqual(
    load(file).todos.map((item) => item.priority),
    ["normal", "normal"],
  );

  const mixed = join(dirname(file), "mixed.csv");
  writeFileSync(mixed, "text,done,tags,due,priority\nBlank,false,,,\nLoud,false,,,HIGH\n");
  const dest = join(dirname(file), "mixed.json");
  assert.equal(run(["import", mixed], dest).stdout, "Imported 2 todos.");
  assert.deepEqual(
    load(dest).todos.map((item) => [item.text, item.priority]),
    [
      ["Blank", "normal"],
      ["Loud", "high"],
    ],
  );
});

test("an old store without priority is normal until the next save", () => {
  const file = tempFile();
  const raw = `${JSON.stringify({
    nextId: 2,
    todos: [{ id: 1, text: "legacy", done: false, tags: ["work"], due: null, createdAt: "2026-12-06T00:00:00.000Z" }],
  }, null, 2)}\n`;
  writeFileSync(file, raw);
  assert.equal(load(file).todos[0].priority, "normal");
  assert.match(run(["list"], file).stdout, /normal/);
  assert.equal(readFileSync(file, "utf8"), raw);

  assert.equal(run(["done", "1"], file).stdout, "Completed #1: legacy");
  const saved = load(file).todos[0];
  assert.equal(saved.priority, "normal");
  assert.equal(saved.done, true);
  assert.equal(saved.text, "legacy");
  assert.deepEqual(saved.tags, ["work"]);
  assert.match(readFileSync(file, "utf8"), /"priority": "normal"/);
});

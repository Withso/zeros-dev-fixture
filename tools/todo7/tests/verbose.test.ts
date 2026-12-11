import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { parseVerboseOption } from "../src/args.ts";
import { run } from "../src/cli.ts";
import { formatTodoTable } from "../src/format.ts";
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

test("parseVerboseOption accepts one flag anywhere before --", () => {
  assert.deepEqual(parseVerboseOption(["--verbose", "add", "task"]), { verbose: true, rest: ["add", "task"] });
  assert.deepEqual(parseVerboseOption(["list", "--verbose", "--tag", "work"]), {
    verbose: true,
    rest: ["list", "--tag", "work"],
  });
  assert.deepEqual(parseVerboseOption(["add", "--", "--verbose"]), {
    verbose: false,
    rest: ["add", "--", "--verbose"],
  });
  assert.throws(() => parseVerboseOption(["--verbose", "--verbose", "list"]), /--verbose was given more than once/);
  assert.throws(() => parseVerboseOption(["list", "--verbose=true"]), /--verbose does not take a value/);
});

test("verbose add, done, and remove include record details and the store path", () => {
  const file = tempFile();
  const added = run(["--verbose", "add", "Ship report", "--tag", "work", "--due", "2026-12-15"], file);
  assert.equal(added.code, 0, added.stderr);
  assert.match(added.stdout, /^Added #1: Ship report \[work\] due 2026-12-15\n/);
  assert.match(added.stdout, /id: 1\npriority: normal\ntags: work\ndue: 2026-12-15\ncreated: \d{4}-\d{2}-\d{2}T/);
  assert.match(added.stdout, new RegExp(`store: ${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  const createdAt = load(file).todos[0].createdAt;

  const done = run(["done", "--verbose", "1"], file);
  assert.equal(done.stdout, `Completed #1: Ship report\nid: 1\npriority: normal\ntags: work\ndue: 2026-12-15\ncreated: ${createdAt}\nstore: ${file}`);
  assert.equal(load(file).todos[0].done, true);

  const removed = run(["remove", "1", "--verbose"], file);
  assert.equal(
    removed.stdout,
    `Removed #1: Ship report\nid: 1\npriority: normal\ntags: work\ndue: 2026-12-15\ncreated: ${createdAt}\nstore: ${file}`,
  );
  assert.deepEqual(load(file).todos, []);
});

test("verbose list adds a Created column and does not change the default table", () => {
  const createdAt = "2026-12-06T00:00:00.000Z";
  const rows = [todo({ id: 1, text: "Ship", tags: ["work"], due: "2026-12-15", createdAt })];
  assert.equal(
    formatTodoTable(rows, { verbose: true }),
    [
      "ID  Status  Due         Tags  Priority  Created                   Task",
      "--  ------  ----------  ----  --------  ------------------------  ----",
      "1   [ ]     2026-12-15  work  normal    2026-12-06T00:00:00.000Z  Ship",
    ].join("\n"),
  );

  const file = tempFile();
  save(file, { nextId: 2, todos: rows });
  const before = readFileSync(file, "utf8");
  const listed = run(["list", "--verbose"], file);
  assert.equal(listed.stdout, `${formatTodoTable(rows, { verbose: true })}\nstore: ${file}`);
  assert.equal(run(["list"], file).stdout, formatTodoTable(rows));
  assert.equal(readFileSync(file, "utf8"), before);

  const missing = tempFile();
  assert.equal(run(["--verbose", "list"], missing).stdout, `No todos.\nstore: ${missing}`);
  assert.equal(existsSync(missing), false);
});

test("verbose import lists new rows and verbose export keeps CSV on stdout", () => {
  const file = tempFile();
  const csv = join(dirname(file), "incoming.csv");
  writeFileSync(csv, "text,done,tags,due\nShip report,false,work,2026-12-15\nBuy milk,true,,\n");
  const imported = run(["import", "--verbose", csv], file);
  assert.equal(imported.stderr, "");
  assert.equal(imported.stdout, "Imported 2 todos.\n#1: Ship report [work] due 2026-12-15\n#2: Buy milk");

  const before = readFileSync(file, "utf8");
  const quiet = run(["export"], file);
  const verbose = run(["--verbose", "export"], file);
  assert.equal(verbose.stdout, quiet.stdout);
  assert.equal(verbose.stderr, `Exported 2 todos from ${file}`);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("verbose stats names overdue todos and tag members", () => {
  const file = tempFile();
  save(file, {
    nextId: 4,
    todos: [
      todo({ id: 1, text: "past work", tags: ["Work"], due: "2026-12-05" }),
      todo({ id: 2, text: "done work", done: true, tags: ["work"], due: "2026-12-01" }),
      todo({ id: 3, text: "untimed" }),
    ],
  });
  const before = readFileSync(file, "utf8");
  const verbose = run(["stats", "--verbose"], file, { today: "2026-12-06" });
  assert.equal(
    verbose.stdout,
    [
      "Total: 3",
      "Pending: 2",
      "Done: 1",
      "Overdue: 1",
      "Tags:",
      "  Work: 2",
      "Overdue todos:",
      "  #1 past work",
      "Tag members:",
      "  Work: #1, #2",
      `store: ${file}`,
    ].join("\n"),
  );
  const quiet = run(["stats"], file, { today: "2026-12-06" });
  assert.doesNotMatch(quiet.stdout, /Overdue todos:/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("a repeated or valued --verbose is a usage error and does not write", () => {
  const file = tempFile();
  run(["add", "keep"], file);
  const before = readFileSync(file, "utf8");
  const repeated = run(["--verbose", "add", "--verbose", "another"], file);
  assert.equal(repeated.code, 2);
  assert.match(repeated.stderr, /--verbose was given more than once/);
  const valued = run(["list", "--verbose=true"], file);
  assert.equal(valued.code, 2);
  assert.match(valued.stderr, /--verbose does not take a value/);
  assert.match(run(["--verbose"], file).stdout, /--verbose/);
  assert.equal(readFileSync(file, "utf8"), before);
});

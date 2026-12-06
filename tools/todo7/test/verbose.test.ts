import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseVerboseOption } from "../src/args.ts";
import { run } from "../src/cli.ts";
import { load, save, type Todo } from "../src/store.ts";
import { tempFile } from "../tests/helpers.ts";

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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test("--verbose before the command adds details on stdout", () => {
  const file = tempFile();
  const added = run(["--verbose", "add", "Ship report", "--tag", "work", "--due", "2026-12-15"], file);
  assert.equal(added.code, 0, added.stderr);
  assert.equal(added.stderr, "");
  assert.match(added.stdout, /^Added #1: Ship report \[work\] due 2026-12-15\n/);
  assert.match(added.stdout, /id: 1\npriority: normal\ntags: work\ndue: 2026-12-15\ncreated: \d{4}-\d{2}-\d{2}T/);
  assert.match(added.stdout, new RegExp(`store: ${escapeRegExp(file)}$`));
  assert.equal(load(file).todos[0].text, "Ship report");
});

test("--verbose after the command still enables verbose stdout", () => {
  const file = tempFile();
  assert.equal(run(["add", "Ship report", "--tag", "work"], file).stderr, "");
  const createdAt = load(file).todos[0].createdAt;

  const done = run(["done", "--verbose", "1"], file);
  assert.equal(done.stderr, "");
  assert.equal(
    done.stdout,
    `Completed #1: Ship report\nid: 1\npriority: normal\ntags: work\ndue: (none)\ncreated: ${createdAt}\nstore: ${file}`,
  );

  const removed = run(["remove", "1", "--verbose"], file);
  assert.equal(removed.stderr, "");
  assert.equal(
    removed.stdout,
    `Removed #1: Ship report\nid: 1\npriority: normal\ntags: work\ndue: (none)\ncreated: ${createdAt}\nstore: ${file}`,
  );
  assert.deepEqual(load(file).todos, []);
});

test("--verbose before and after list print the same stdout and empty stderr", () => {
  const file = tempFile();
  const rows = [todo({ id: 1, text: "Ship", tags: ["work"], due: "2026-12-15" })];
  save(file, { nextId: 2, todos: rows });
  const before = readFileSync(file, "utf8");
  const leading = run(["--verbose", "list"], file);
  const trailing = run(["list", "--verbose"], file);
  assert.equal(leading.stderr, "");
  assert.equal(trailing.stderr, "");
  assert.equal(leading.stdout, trailing.stdout);
  assert.match(leading.stdout, /Created/);
  assert.match(leading.stdout, new RegExp(`store: ${escapeRegExp(file)}$`));
  assert.doesNotMatch(run(["list"], file).stdout, /Created/);
  assert.equal(run(["list"], file).stderr, "");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("--verbose after -- is task text and does not turn verbose on", () => {
  const file = tempFile();
  assert.deepEqual(parseVerboseOption(["add", "--", "--verbose"]), {
    verbose: false,
    rest: ["add", "--", "--verbose"],
  });
  const added = run(["add", "--", "--verbose"], file);
  assert.equal(added.code, 0, added.stderr);
  assert.equal(added.stderr, "");
  assert.equal(added.stdout, "Added #1: --verbose");
  assert.equal(load(file).todos[0].tags.length, 0);
  assert.equal(load(file).todos[0].due, null);
});

test("a repeated --verbose is a usage error on stderr and does not write", () => {
  const file = tempFile();
  run(["add", "keep"], file);
  const before = readFileSync(file, "utf8");
  const repeated = run(["--verbose", "add", "--verbose", "another"], file);
  assert.equal(repeated.code, 2);
  assert.equal(repeated.stdout, "");
  assert.match(repeated.stderr, /^Error: --verbose was given more than once/);
  assert.match(repeated.stderr, /Usage: todo7/);
  assert.equal(run(["list", "--verbose", "--verbose"], file).code, 2);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.throws(() => parseVerboseOption(["--verbose", "stats", "--verbose"]), /--verbose was given more than once/);
});

test("a value on --verbose is a usage error on stderr and does not write", () => {
  const missing = tempFile();
  for (const args of [
    ["--verbose=true", "list"],
    ["list", "--verbose=1"],
    ["--verbose=", "export"],
    ["stats", "--verbose=yes"],
  ]) {
    const result = run(args, missing);
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Error: --verbose does not take a value/);
    assert.match(result.stderr, /Usage: todo7/);
  }
  assert.equal(existsSync(missing), false);
  assert.throws(() => parseVerboseOption(["--verbose=true"]), /--verbose does not take a value/);
});

test("verbose export keeps CSV on stdout and writes the note on stderr", () => {
  const file = tempFile();
  save(file, {
    nextId: 3,
    todos: [
      todo({ id: 1, text: "Ship report", tags: ["work"], due: "2026-12-15" }),
      todo({ id: 2, text: "Buy milk", done: true }),
    ],
  });
  const before = readFileSync(file, "utf8");
  const quiet = run(["export"], file);
  const leading = run(["--verbose", "export"], file);
  const trailing = run(["export", "--verbose"], file);
  assert.equal(quiet.stderr, "");
  assert.equal(leading.stdout, quiet.stdout);
  assert.equal(trailing.stdout, quiet.stdout);
  assert.equal(leading.stderr, `Exported 2 todos from ${file}`);
  assert.equal(trailing.stderr, leading.stderr);
  assert.doesNotMatch(leading.stdout, /Exported 2 todos/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("verbose stats details stay on stdout and a repeated flag leaves stderr only", () => {
  const file = tempFile();
  save(file, {
    nextId: 2,
    todos: [todo({ id: 1, text: "past work", tags: ["work"], due: "2026-12-05" })],
  });
  const before = readFileSync(file, "utf8");
  const verbose = run(["--verbose", "stats"], file, { today: "2026-12-06" });
  assert.equal(verbose.code, 0, verbose.stderr);
  assert.equal(verbose.stderr, "");
  assert.match(verbose.stdout, /Overdue todos:\n {2}#1 past work/);
  assert.match(verbose.stdout, /Tag members:\n {2}work: #1/);
  assert.match(verbose.stdout, new RegExp(`store: ${escapeRegExp(file)}$`));
  assert.doesNotMatch(run(["stats"], file, { today: "2026-12-06" }).stdout, /Overdue todos:/);

  const repeated = run(["stats", "--verbose", "--verbose"], file, { today: "2026-12-06" });
  assert.equal(repeated.code, 2);
  assert.equal(repeated.stdout, "");
  assert.match(repeated.stderr, /--verbose was given more than once/);
  assert.equal(readFileSync(file, "utf8"), before);
});

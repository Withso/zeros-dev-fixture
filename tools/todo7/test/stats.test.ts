import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { save, type Todo } from "../src/store.ts";
import { tempFile } from "../tests/helpers.ts";

const today = "2026-12-06";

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

function stats(lines: string[]): string {
  return lines.join("\n");
}

test("an empty missing store prints zeroes and does not create a file", () => {
  const missing = tempFile();
  assert.deepEqual(run(["stats"], missing, { today }), {
    code: 0,
    stdout: stats(["Total: 0", "Pending: 0", "Done: 0", "Overdue: 0", "Tags:", "  (none)"]),
    stderr: "",
  });
  assert.equal(existsSync(missing), false);
});

test("an empty saved store and a whitespace file print zeroes without rewriting", () => {
  const empty = tempFile();
  save(empty, { nextId: 5, todos: [] });
  const saved = readFileSync(empty, "utf8");
  assert.equal(run(["stats"], empty, { today }).stdout, stats(["Total: 0", "Pending: 0", "Done: 0", "Overdue: 0", "Tags:", "  (none)"]));
  assert.equal(readFileSync(empty, "utf8"), saved);

  const blank = tempFile();
  writeFileSync(blank, " \n\t");
  assert.equal(run(["stats"], blank, { today }).stdout, stats(["Total: 0", "Pending: 0", "Done: 0", "Overdue: 0", "Tags:", "  (none)"]));
  assert.equal(readFileSync(blank, "utf8"), " \n\t");
});

test("all done counts every todo done and none overdue", () => {
  const file = tempFile();
  save(file, {
    nextId: 4,
    todos: [
      todo({ id: 1, text: "past", done: true, tags: ["work"], due: "2026-12-01" }),
      todo({ id: 2, text: "today", done: true, tags: ["work"], due: today }),
      todo({ id: 3, text: "untimed", done: true }),
    ],
  });
  const before = readFileSync(file, "utf8");
  assert.equal(
    run(["stats"], file, { today }).stdout,
    stats(["Total: 3", "Pending: 0", "Done: 3", "Overdue: 0", "Tags:", "  work: 2"]),
  );
  assert.equal(readFileSync(file, "utf8"), before);
});

test("a due date equal to today is not overdue", () => {
  const file = tempFile();
  save(file, {
    nextId: 5,
    todos: [
      todo({ id: 1, text: "yesterday", tags: ["home"], due: "2026-12-05" }),
      todo({ id: 2, text: "today", tags: ["home"], due: today }),
      todo({ id: 3, text: "tomorrow", due: "2026-12-07" }),
      todo({ id: 4, text: "done past", done: true, due: "2026-12-01" }),
    ],
  });
  assert.equal(
    run(["stats"], file, { today }).stdout,
    stats(["Total: 4", "Pending: 3", "Done: 1", "Overdue: 1", "Tags:", "  home: 2"]),
  );
  const invalid = run(["stats"], file, { today: "2026-02-31" });
  assert.equal(invalid.code, 1);
  assert.match(invalid.stderr, /today must be YYYY-MM-DD, got 2026-02-31/);
  assert.doesNotMatch(invalid.stderr, /Usage: todo7/);
});

test("many tags on one todo are counted once each", () => {
  const file = tempFile();
  const tags = ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "Work"];
  save(file, {
    nextId: 3,
    todos: [
      todo({ id: 1, text: "many", tags: [...tags, "work"] }),
      todo({ id: 2, text: "again", tags }),
    ],
  });
  assert.equal(
    run(["stats"], file, { today }).stdout,
    stats([
      "Total: 2",
      "Pending: 2",
      "Done: 0",
      "Overdue: 0",
      "Tags:",
      "  t1: 2",
      "  t2: 2",
      "  t3: 2",
      "  t4: 2",
      "  t5: 2",
      "  t6: 2",
      "  t7: 2",
      "  Work: 2",
    ]),
  );
});

test("the first spelling of a tag is kept as later todos increment it", () => {
  const file = tempFile();
  save(file, {
    nextId: 4,
    todos: [
      todo({ id: 1, text: "first", tags: ["Work"] }),
      todo({ id: 2, text: "second", tags: ["work", "Home"] }),
      todo({ id: 3, text: "third", done: true, tags: ["HOME", "work"] }),
    ],
  });
  assert.equal(
    run(["stats"], file, { today }).stdout,
    stats(["Total: 3", "Pending: 2", "Done: 1", "Overdue: 0", "Tags:", "  Work: 3", "  Home: 2"]),
  );
});

test("todos with no tags still count and the tag list is none", () => {
  const file = tempFile();
  save(file, {
    nextId: 3,
    todos: [
      todo({ id: 1, text: "open", due: "2026-12-01" }),
      todo({ id: 2, text: "closed", done: true, due: "2026-12-01" }),
    ],
  });
  assert.equal(
    run(["stats"], file, { today }).stdout,
    stats(["Total: 2", "Pending: 1", "Done: 1", "Overdue: 1", "Tags:", "  (none)"]),
  );
});

test("overdue equals pending when every open todo is past due", () => {
  const file = tempFile();
  save(file, {
    nextId: 4,
    todos: [
      todo({ id: 1, text: "late a", tags: ["a"], due: "2026-12-04" }),
      todo({ id: 2, text: "late b", tags: ["b"], due: "2026-12-05" }),
      todo({ id: 3, text: "finished", done: true, tags: ["a"], due: "2026-11-01" }),
    ],
  });
  assert.equal(
    run(["stats"], file, { today }).stdout,
    stats(["Total: 3", "Pending: 2", "Done: 1", "Overdue: 2", "Tags:", "  a: 2", "  b: 1"]),
  );
});

test("stats does not rewrite the store and a corrupt file exits 1", () => {
  const file = tempFile();
  const raw = `${JSON.stringify({
    owner: "ada",
    nextId: 1,
    todos: [{ id: 4, text: "kept", done: false, tags: ["work"], due: "2026-12-01", createdAt: "", note: "x" }],
  })}\n`;
  writeFileSync(file, raw);
  const result = run(["stats"], file, { today });
  assert.match(result.stdout, /Total: 1/);
  assert.match(result.stdout, /Overdue: 1/);
  assert.match(result.stdout, / {2}work: 1/);
  assert.equal(readFileSync(file, "utf8"), raw);

  const broken = tempFile();
  writeFileSync(broken, "{not json");
  const failed = run(["stats"], broken, { today });
  assert.equal(failed.code, 1);
  assert.equal(failed.stdout, "");
  assert.match(failed.stderr, /Could not parse/);
  assert.equal(readFileSync(broken, "utf8"), "{not json");

  const dir = tempFile("as-dir");
  mkdirSync(dir);
  const directory = run(["stats"], dir, { today });
  assert.equal(directory.code, 1);
  assert.match(directory.stderr, /the path is a directory, not a todo file/);
});

test("extra stats arguments are usage errors and leave the store unchanged", () => {
  const file = tempFile();
  save(file, { nextId: 2, todos: [todo({ id: 1, text: "keep", tags: ["work"] })] });
  const before = readFileSync(file, "utf8");
  const positional = run(["stats", "please"], file, { today });
  assert.equal(positional.code, 2);
  assert.equal(positional.stdout, "");
  assert.match(positional.stderr, /stats does not take positional arguments/);
  assert.match(run(["stats", "--json"], file).stderr, /unknown option "--json"/);
  assert.match(run(["stats", "--", "later"], file).stderr, /stats does not take positional arguments/);
  assert.equal(readFileSync(file, "utf8"), before);
});

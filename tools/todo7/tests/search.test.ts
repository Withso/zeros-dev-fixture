import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { formatTodoTable } from "../src/format.ts";
import { save, type Todo } from "../src/store.ts";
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

test("search matches task text without case sensitivity and does not write", () => {
  const missing = tempFile();
  assert.equal(run(["search", "report"], missing).stdout, "No todos.");
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "Ship report", tags: ["home"], due: "2026-12-01" }),
    todo({ id: 2, text: "Buy milk", tags: ["work"], done: true }),
    todo({ id: 3, text: "REPORT notes", tags: ["work"], due: "2026-12-20" }),
  ];
  save(file, { nextId: 4, todos: rows });
  const before = readFileSync(file, "utf8");
  const found = run(["search", "RePoRt"], file);
  assert.equal(found.code, 0);
  assert.equal(found.stdout, formatTodoTable([rows[0], rows[2]]));
  assert.doesNotMatch(found.stdout, /Buy milk/);
  assert.equal(run(["search", "work"], file).stdout, "No todos.");
  assert.equal(run(["search", "ship", "report"], file).stdout, formatTodoTable([rows[0]]));
  assert.equal(run(["search", "report."], file).stdout, "No todos.");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("search combines text, tag, and due-before filters with AND", () => {
  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "Ship report", tags: ["Work", "urgent"], due: "2026-12-10" }),
    todo({ id: 2, text: "Ship report", tags: ["work"], due: "2026-12-20" }),
    todo({ id: 3, text: "Ship report", tags: ["home"], due: "2026-12-01" }),
    todo({ id: 4, text: "Ship report", tags: ["work", "urgent"] }),
    todo({ id: 5, text: "Other report", tags: ["work", "urgent"], due: "2026-12-01" }),
  ];
  save(file, { nextId: 6, todos: rows });
  const matched = run(["search", "ship", "--tag", "work,urgent", "--due-before", "2026-12-15"], file);
  assert.equal(matched.stdout, formatTodoTable([rows[0]]));
  assert.equal(run(["search", "--due-before", "2026-12-15", "SHIP", "--tag", "WORK"], file).stdout, formatTodoTable([rows[0]]));
  assert.equal(run(["search", "ship", "--due-before", "2026-12-10"], file).stdout, formatTodoTable([rows[2]]));
  assert.equal(run(["search", "ship", "--tag", "work", "--due-before", "2026-12-31"], file).stdout, formatTodoTable([rows[0], rows[1]]));
});

test("search rejects blank text, bad filters, and reads a corrupt store only after validation", () => {
  const file = tempFile();
  save(file, { nextId: 2, todos: [todo({ id: 1, text: "Ship report", tags: ["work"] })] });
  const before = readFileSync(file, "utf8");
  const cases: Array<[string[], RegExp]> = [
    [["search"], /search requires some text; search text cannot be blank or whitespace-only/],
    [["search", "   "], /search text cannot be blank or whitespace-only/],
    [["search", "bad\ntext"], /search text cannot contain control characters/],
    [["search", "report", "--tag", "bad tag"], /invalid tag "bad tag"/],
    [["search", "report", "--due-before", "2026-02-31"], /--due-before is not a real calendar date/],
    [["search", "report", "--due-before"], /--due-before requires a value/],
    [["search", "report", "--due-on", "2026-12-01"], /unknown option "--due-on"/],
  ];
  for (const [args, pattern] of cases) {
    const result = run(args, file);
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, pattern);
    assert.equal(readFileSync(file, "utf8"), before);
  }

  assert.equal(run(["search", "--", "--tag"], file).stdout, "No todos.");
  assert.equal(readFileSync(file, "utf8"), before);

  const broken = tempFile();
  writeFileSync(broken, "{not json");
  const invalid = run(["search", " "], broken);
  assert.equal(invalid.code, 2);
  assert.match(invalid.stderr, /cannot be blank or whitespace-only/);
  assert.equal(run(["search", "report"], broken).code, 1);
  assert.match(run(["search", "report"], broken).stderr, /Could not parse/);
  assert.equal(readFileSync(broken, "utf8"), "{not json");

  const verbose = run(["search", "--verbose", "report"], file);
  const match = todo({ id: 1, text: "Ship report", tags: ["work"] });
  assert.equal(verbose.stdout, `${formatTodoTable([match], { verbose: true })}\nstore: ${file}`);
  assert.equal(readFileSync(file, "utf8"), before);
});

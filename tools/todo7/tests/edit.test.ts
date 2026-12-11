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

test("edit replaces only the requested text, tags, or due date", () => {
  const file = tempFile();
  save(file, {
    nextId: 5,
    todos: [
      todo({ id: 1, text: "keep", tags: ["old"], due: "2026-01-01", done: true }),
      todo({ id: 2, text: "Ship report", tags: ["work"], due: "2026-12-15" }),
    ],
  });

  assert.equal(run(["edit", "2", "Final", "report"], file).stdout, "Updated #2: Final report [work] due 2026-12-15");
  assert.equal(run(["edit", "2", "--tag", "home,errand"], file).stdout, "Updated #2: Final report [home, errand] due 2026-12-15");
  assert.equal(run(["edit", "2", "--due", "2026-12-20"], file).stdout, "Updated #2: Final report [home, errand] due 2026-12-20");
  assert.equal(run(["edit", "2", "--clear-due"], file).stdout, "Updated #2: Final report [home, errand]");
  assert.equal(run(["edit", "2", "--clear-tags"], file).stdout, "Updated #2: Final report");

  const [kept, edited] = load(file).todos;
  assert.deepEqual(kept, todo({ id: 1, text: "keep", tags: ["old"], due: "2026-01-01", done: true }));
  assert.equal(edited.text, "Final report");
  assert.deepEqual(edited.tags, []);
  assert.equal(edited.due, null);
  assert.equal(edited.done, false);
  assert.equal(edited.createdAt, "2026-12-06T00:00:00.000Z");
  assert.equal(edited.id, 2);
  assert.equal(load(file).nextId, 5);

  const verbose = run(["edit", "--verbose", "2", "Renamed", "--tag", "work", "--due", "2026-12-31"], file);
  assert.match(verbose.stdout, /^Updated #2: Renamed \[work\] due 2026-12-31\n/);
  assert.match(verbose.stdout, /id: 2\npriority: normal\ntags: work\ndue: 2026-12-31\ncreated: 2026-12-06T00:00:00.000Z/);
  assert.match(verbose.stdout, new RegExp(`store: ${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
});

test("edit accepts literal text after -- and leaves the other fields alone", () => {
  const file = tempFile();
  save(file, { nextId: 2, todos: [todo({ id: 1, text: "old", tags: ["work"], due: "2026-12-01" })] });
  assert.equal(run(["edit", "1", "--", "--tag", "nope"], file).stdout, "Updated #1: --tag nope [work] due 2026-12-01");
  assert.deepEqual(load(file).todos[0].tags, ["work"]);
  assert.equal(load(file).todos[0].due, "2026-12-01");
});

test("edit rejects invalid changes and a missing id without writing", () => {
  const file = tempFile();
  save(file, { nextId: 2, todos: [todo({ id: 1, text: "keep", tags: ["work"], due: "2026-12-01" })] });
  const before = readFileSync(file, "utf8");
  const cases: Array<[string[], RegExp]> = [
    [["edit"], /edit requires a positive integer id/],
    [["edit", "0", "text"], /edit id must be a positive integer; got "0"/],
    [["edit", "01", "--tag", "home"], /leading zeros/],
    [["edit", "-1", "--due", "2026-12-02"], /got "-1"/],
    [["edit", "1"], /edit requires a new text, --tag, --clear-tags, --due, or --clear-due/],
    [["edit", "1", "   "], /edit requires some text; task text cannot be blank or whitespace-only/],
    [["edit", "1", "bad\ntext"], /control characters/],
    [["edit", "1", "--tag", "bad tag"], /invalid tag "bad tag"/],
    [["edit", "1", "--due", "2026-02-31"], /not a real calendar date/],
    [["edit", "1", "--due", "2026-12-01", "--clear-due"], /cannot use --due and --clear-due together/],
    [["edit", "1", "--tag", "home", "--clear-tags"], /cannot use --tag and --clear-tags together/],
  ];
  for (const [args, pattern] of cases) {
    const result = run(args, file);
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, pattern);
    assert.equal(readFileSync(file, "utf8"), before);
  }
  assert.deepEqual(run(["edit", "9", "--tag", "home"], file), {
    code: 1,
    stdout: "",
    stderr: "Error: no todo with id 9.",
  });
  assert.equal(readFileSync(file, "utf8"), before);

  const missing = tempFile();
  assert.equal(run(["edit", "1", "hello"], missing).code, 1);
  assert.equal(existsSync(missing), false);
});

test("edit reports invalid input before reading a corrupt store", () => {
  const file = tempFile();
  writeFileSync(file, "{not json");
  const result = run(["edit", "1", "--due", "2026-02-31"], file);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /not a real calendar date/);
  assert.equal(run(["edit", "1", "fixed"], file).code, 1);
  assert.match(run(["edit", "1", "fixed"], file).stderr, /Could not parse/);
  assert.equal(readFileSync(file, "utf8"), "{not json");
});

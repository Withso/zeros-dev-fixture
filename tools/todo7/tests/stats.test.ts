import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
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

test("stats counts status, tags, and overdue without writing the store", () => {
  const file = tempFile();
  save(file, {
    nextId: 1,
    todos: [
      todo({ id: 1, text: "past work", tags: ["Work", "work"], due: "2026-12-05" }),
      todo({ id: 2, text: "today home", tags: ["home"], due: "2026-12-06" }),
      todo({ id: 3, text: "done work", done: true, tags: ["work"], due: "2026-12-01" }),
      todo({ id: 4, text: "untimed", tags: ["work"] }),
      todo({ id: 5, text: "future", tags: ["home", "later"], due: "2026-12-07" }),
    ],
  });
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["stats"], file, { today: "2026-12-06" }), {
    code: 0,
    stdout: [
      "Total: 5",
      "Pending: 4",
      "Done: 1",
      "Overdue: 1",
      "Tags:",
      "  Work: 3",
      "  home: 2",
      "  later: 1",
    ].join("\n"),
    stderr: "",
  });
  assert.equal(readFileSync(file, "utf8"), before);

  const doneOnly = run(["stats"], file, { today: "2026-12-01" });
  assert.match(doneOnly.stdout, /Overdue: 0/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("stats on an empty store prints zeroes and rejects arguments", () => {
  const missing = tempFile();
  assert.deepEqual(run(["stats"], missing, { today: "2026-12-06" }), {
    code: 0,
    stdout: ["Total: 0", "Pending: 0", "Done: 0", "Overdue: 0", "Tags:", "  (none)"].join("\n"),
    stderr: "",
  });
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  run(["add", "one", "--tag", "work"], file);
  const before = readFileSync(file, "utf8");
  const extra = run(["stats", "please"], file);
  assert.equal(extra.code, 2);
  assert.match(extra.stderr, /stats does not take positional arguments/);
  assert.match(run(["stats", "--json"], file).stderr, /unknown option "--json"/);
  assert.equal(readFileSync(file, "utf8"), before);
});

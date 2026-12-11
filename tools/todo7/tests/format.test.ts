import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTodoTable } from "../src/format.ts";
import type { Todo } from "../src/store.ts";

function todo(partial: Pick<Todo, "id" | "text" | "done"> & Partial<Todo>): Todo {
  return {
    tags: [],
    due: null,
    createdAt: "2026-12-06T00:00:00.000Z",
    priority: "normal",
    ...partial,
  };
}

test("formatTodoTable reports an empty list", () => {
  assert.equal(formatTodoTable([]), "No todos.");
});

test("formatTodoTable aligns id, status, due, tags, and task", () => {
  const out = formatTodoTable([
    todo({ id: 1, text: "Ship it", done: false, tags: ["work", "home"], due: "2026-12-10" }),
    todo({ id: 12, text: "Done", done: true }),
  ]);
  assert.equal(
    out,
    [
      "ID  Status  Due         Tags        Priority  Task",
      "--  ------  ----------  ----------  --------  -------",
      "1   [ ]     2026-12-10  work, home  normal    Ship it",
      "12  [x]     -           -           normal    Done",
    ].join("\n"),
  );
});

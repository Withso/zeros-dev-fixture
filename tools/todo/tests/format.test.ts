import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTable } from "../src/format.ts";

test("formatTable shows a placeholder for an empty list", () => {
  assert.equal(formatTable([]), "No todos.");
});

test("formatTable aligns columns", () => {
  const table = formatTable([
    { id: 1, text: "buy milk", done: false, createdAt: "" },
    { id: 12, text: "walk dog", done: true, createdAt: "" },
  ]);
  assert.equal(
    table,
    [
      "ID  Done  Task",
      "--  ----  --------",
      "1   [ ]   buy milk",
      "12  [x]   walk dog",
    ].join("\n"),
  );
});

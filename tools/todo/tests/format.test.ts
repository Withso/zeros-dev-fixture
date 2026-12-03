import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTable } from "../src/format.ts";

test("formatTable reports an empty list", () => {
  assert.equal(formatTable([]), "No todos.");
});

test("formatTable aligns columns", () => {
  const out = formatTable([
    { id: 1, text: "Buy milk", done: false, createdAt: "" },
    { id: 12, text: "Write tests", done: true, createdAt: "" },
  ]);
  assert.equal(
    out,
    [
      "ID  Done  Task",
      "--  ----  -----------",
      "1   [ ]   Buy milk",
      "12  [x]   Write tests",
    ].join("\n"),
  );
});

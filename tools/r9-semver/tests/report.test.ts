import assert from "node:assert/strict";
import { test } from "node:test";
import { alignTable, markdownTable, summaryLine } from "../src/report.ts";

test("alignTable pads columns and keeps the outdated header shape", () => {
  assert.equal(
    alignTable(
      ["Package", "Range", "Latest"],
      [
        ["left-pad", "1.1.0", "1.1.2"],
        ["ms", "~2.1.3", "2.2.0"],
      ],
    ),
    [
      "Package   Range   Latest",
      "--------  ------  ------",
      "left-pad  1.1.0   1.1.2",
      "ms        ~2.1.3  2.2.0",
    ].join("\n"),
  );
});

test("markdownTable escapes pipes in cells", () => {
  assert.equal(
    markdownTable(["Range"], [["^1.2 || ^2.0"]]),
    ["| Range |", "| --- |", "| ^1.2 \\|\\| ^2.0 |"].join("\n"),
  );
});

test("summaryLine pluralizes and skips zero counts", () => {
  assert.equal(summaryLine(0, "violation", "violations", [["outside", 0]]), "0 violations.");
  assert.equal(
    summaryLine(1, "violation", "violations", [["outside", 1], ["not semver", 0]]),
    "1 violation (1 outside).",
  );
  assert.equal(
    summaryLine(3, "outdated dependency", "outdated dependencies", [["major", 2], ["minor", 0], ["patch", 1]]),
    "3 outdated dependencies (2 major, 1 patch).",
  );
});

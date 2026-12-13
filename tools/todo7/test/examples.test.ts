import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { tempFile } from "../tests/helpers.ts";

const checked = [
  "Add a tagged todo with a due date",
  "Add a high-priority todo",
  "List every todo",
  "Search for report",
  "Mark milk done",
  "Raise the report priority",
];

interface Example {
  goal: string;
  command: string;
  expected: string;
}

function examples(): Example[] {
  const markdown = readFileSync(new URL("../../../docs/run7/usage-examples.md", import.meta.url), "utf8");
  const rows: Example[] = [];
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("|") || line.startsWith("| --- |")) continue;
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells[0] === "Goal") continue;
    rows.push({
      goal: cells[0],
      command: cells[1].replaceAll("`", ""),
      expected: cells[2].replaceAll("`", "").replaceAll("<br>", "\n"),
    });
  }
  return rows;
}

test("six usage examples match the documented output", () => {
  const file = tempFile();
  const selected = examples().filter((example) => checked.includes(example.goal));
  assert.equal(selected.length, 6);
  assert.deepEqual(selected.map((example) => example.goal), checked);

  for (const example of selected) {
    assert.match(example.command, /^node src\/cli\.ts --file \.\/examples\.json /);
    const args = example.command.replace(/^node src\/cli\.ts --file \.\/examples\.json /, "").split(" ");
    const result = run(args, file);
    assert.equal(result.code, 0, example.goal);
    assert.equal(result.stderr, "", example.goal);
    assert.equal(result.stdout, example.expected, example.goal);
  }
});

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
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

function assertUsage(file: string, args: string[], pattern: RegExp): void {
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const result = run(args, file);
  assert.equal(result.code, 2, args.join(" "));
  assert.equal(result.stdout, "");
  assert.match(result.stderr, pattern);
  assert.match(result.stderr, /Usage: todo7/);
  if (before === null) assert.equal(existsSync(file), false);
  else assert.equal(readFileSync(file, "utf8"), before);
}

function shows(stdout: string, text: string): void {
  assert.match(stdout, new RegExp(`\\b${text}\\b`));
}

function hides(stdout: string, text: string): void {
  assert.doesNotMatch(stdout, new RegExp(`\\b${text}\\b`));
}

test("leap-year February 29 is accepted only in leap years", () => {
  const file = tempFile();
  for (const due of ["2024-02-29", "2000-02-29"]) {
    assert.equal(run(["add", due, "--due", due], file).code, 0, due);
  }
  assert.deepEqual(
    load(file).todos.map((item) => item.due),
    ["2024-02-29", "2000-02-29"],
  );
  const before = readFileSync(file, "utf8");
  for (const due of ["1900-02-29", "2100-02-29", "2023-02-29", "2026-02-29"]) {
    assertUsage(file, ["add", "bad", "--due", due], new RegExp(`--due is not a real calendar date: "${due}"`));
  }
  assert.equal(readFileSync(file, "utf8"), before);
});

test("February ends on the 28th, or the 29th in a leap year", () => {
  const file = tempFile();
  for (const due of ["2026-02-28", "2024-02-28", "2024-02-29"]) {
    assert.equal(run(["add", due, "--due", due], file).code, 0, due);
  }
  const before = readFileSync(file, "utf8");
  for (const due of ["2026-02-29", "2026-02-30", "2024-02-30", "2024-02-31"]) {
    assertUsage(file, ["add", "bad", "--due", due], new RegExp(`--due is not a real calendar date: "${due}"`));
  }
  assert.equal(readFileSync(file, "utf8"), before);
});

test("30-day months reject day 31", () => {
  const file = tempFile();
  for (const month of ["04", "06", "09", "11"]) {
    assert.equal(run(["add", month, "--due", `2026-${month}-30`], file).code, 0, month);
  }
  const before = readFileSync(file, "utf8");
  for (const month of ["04", "06", "09", "11"]) {
    const due = `2026-${month}-31`;
    assertUsage(file, ["add", "bad", "--due", due], new RegExp(`--due is not a real calendar date: "${due}"`));
  }
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(
    load(file).todos.map((item) => item.due),
    ["2026-04-30", "2026-06-30", "2026-09-30", "2026-11-30"],
  );
});

test("31-day months accept day 31 and reject day 32", () => {
  const file = tempFile();
  for (const month of ["01", "03", "05", "07", "08", "10", "12"]) {
    assert.equal(run(["add", month, "--due", `2026-${month}-31`], file).code, 0, month);
  }
  const before = readFileSync(file, "utf8");
  for (const due of ["2026-01-32", "2026-03-32", "2026-12-32"]) {
    assertUsage(file, ["list", "--due-on", due], new RegExp(`--due-on is not a real calendar date: "${due}"`));
  }
  assert.equal(readFileSync(file, "utf8"), before);
});

test("month 0 and day 0 are not calendar dates", () => {
  const file = tempFile();
  for (const due of ["2026-00-01", "2026-00-31", "2026-01-00", "2026-02-00", "2026-12-00", "2026-00-00"]) {
    assertUsage(file, ["add", "bad", "--due", due], new RegExp(`--due is not a real calendar date: "${due}"`));
  }
});

test("years 0000 through 0099 are rejected and 0100 through 9999 are the bounds", () => {
  const file = tempFile();
  for (const due of ["0100-01-01", "9999-12-31"]) {
    assert.equal(run(["add", due, "--due", due], file).code, 0, due);
  }
  const before = readFileSync(file, "utf8");
  for (const due of ["0000-01-01", "0004-02-29", "0099-12-31", "0100-02-29", "9999-12-32"]) {
    assertUsage(file, ["add", "bad", "--due", due], new RegExp(`--due is not a real calendar date: "${due}"`));
  }
  assert.equal(readFileSync(file, "utf8"), before);
});

test("misshapen due values are rejected before the calendar check", () => {
  const file = tempFile();
  assert.equal(run(["add", "keep", "--due", "2026-02-28"], file).code, 0);
  const shape = [
    "2026-2-29",
    "2026-02-9",
    "2026/02/28",
    "2026-02-28T00:00:00Z",
    " 2026-02-28",
    "2026-02-28 ",
    "02-28-2026",
  ];
  for (const due of shape) {
    assertUsage(
      file,
      ["add", "bad", "--due", due],
      new RegExp(`--due must be YYYY-MM-DD with no extra characters; got "${due.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`),
    );
  }
  assertUsage(file, ["add", "bad", "--due"], /^Error: --due requires a value/);
  assertUsage(file, ["add", "bad", "--due="], /^Error: --due requires a value/);
  assertUsage(file, ["list", "--due-before", "2026-02-29 "], /--due-before must be YYYY-MM-DD with no extra characters/);
});

test("due filters are exclusive around a leap day", () => {
  const file = tempFile();
  for (const due of ["2024-02-28", "2024-02-29", "2024-03-01"]) {
    assert.equal(run(["add", due, "--due", due], file).code, 0, due);
  }
  assert.equal(run(["add", "undated"], file).code, 0);
  const before = readFileSync(file, "utf8");

  const on = run(["list", "--due-on", "2024-02-29"], file).stdout;
  shows(on, "2024-02-29");
  hides(on, "2024-02-28");
  hides(on, "2024-03-01");
  hides(on, "undated");

  const beforeDay = run(["list", "--due-before", "2024-02-29"], file).stdout;
  shows(beforeDay, "2024-02-28");
  hides(beforeDay, "2024-02-29");
  hides(beforeDay, "2024-03-01");
  hides(beforeDay, "undated");

  const afterDay = run(["list", "--due-after", "2024-02-29"], file).stdout;
  shows(afterDay, "2024-03-01");
  hides(afterDay, "2024-02-29");
  hides(afterDay, "2024-02-28");

  const throughLeap = run(["list", "--due-before", "2024-03-01"], file).stdout;
  shows(throughLeap, "2024-02-28");
  shows(throughLeap, "2024-02-29");
  hides(throughLeap, "2024-03-01");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("due filters cross month ends in calendar order", () => {
  const file = tempFile();
  for (const due of ["2026-01-31", "2026-02-01", "2026-04-30", "2026-05-01"]) {
    assert.equal(run(["add", due, "--due", due], file).code, 0, due);
  }
  const before = readFileSync(file, "utf8");

  const intoFebruary = run(["list", "--due-before", "2026-02-01"], file).stdout;
  shows(intoFebruary, "2026-01-31");
  hides(intoFebruary, "2026-02-01");

  const afterApril = run(["list", "--due-after", "2026-04-30"], file).stdout;
  shows(afterApril, "2026-05-01");
  hides(afterApril, "2026-04-30");

  const onApril = run(["list", "--due-on", "2026-04-30"], file).stdout;
  shows(onApril, "2026-04-30");
  hides(onApril, "2026-05-01");
  hides(onApril, "2026-01-31");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("overdue uses a strict day boundary around leap day and month end", () => {
  const file = tempFile();
  assert.equal(run(["add", "jan-end", "--due", "2024-01-31"], file).code, 0);
  assert.equal(run(["add", "leap", "--due", "2024-02-29"], file).code, 0);
  assert.equal(run(["add", "march", "--due", "2024-03-01"], file).code, 0);
  assert.equal(run(["add", "finished", "--due", "2024-02-28"], file).code, 0);
  assert.equal(run(["done", "4"], file).code, 0);
  assert.equal(run(["add", "undated"], file).code, 0);
  const before = readFileSync(file, "utf8");

  const marchFirst = run(["list", "--overdue"], file, { today: "2024-03-01" }).stdout;
  shows(marchFirst, "jan-end");
  shows(marchFirst, "leap");
  hides(marchFirst, "march");
  hides(marchFirst, "finished");
  hides(marchFirst, "undated");

  const onLeapDay = run(["list", "--overdue"], file, { today: "2024-02-29" }).stdout;
  shows(onLeapDay, "jan-end");
  hides(onLeapDay, "leap");
  hides(onLeapDay, "march");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("every date flag rejects the same impossible and misshapen values", () => {
  const file = tempFile();
  assert.equal(run(["add", "keep", "--due", "2026-01-31"], file).code, 0);
  const flags = ["--due", "--due-on", "--due-before", "--due-after"] as const;
  for (const flag of flags) {
    const command = flag === "--due" ? ["add", "bad", flag, "2026-02-29"] : ["list", flag, "2026-02-29"];
    assertUsage(file, command, new RegExp(`${flag.slice(2)} is not a real calendar date: "2026-02-29"`));
    const shaped = flag === "--due" ? ["add", "bad", flag, "2026-4-31"] : ["list", flag, "2026-4-31"];
    assertUsage(file, shaped, new RegExp(`${flag.slice(2)} must be YYYY-MM-DD with no extra characters; got "2026-4-31"`));
  }
});

test("a stored impossible due date fails to load and null due dates are skipped", () => {
  for (const due of ["2026-02-31", "2026-04-31", "1900-02-29"]) {
    const file = tempFile();
    const raw = JSON.stringify({
      nextId: 2,
      todos: [{ id: 1, text: "bad", done: false, tags: [], due, createdAt: "" }],
    });
    writeFileSync(file, raw);
    for (const args of [["list"], ["add", "next"], ["list", "--due-on", "2026-01-01"]]) {
      const result = run(args, file);
      assert.equal(result.code, 1, `${due} ${args.join(" ")}`);
      assert.match(result.stderr, /invalid due date/);
      assert.equal(readFileSync(file, "utf8"), raw);
    }
  }

  const file = tempFile();
  save(file, {
    nextId: 3,
    todos: [
      todo({ id: 1, text: "dated", due: "2026-01-31" }),
      todo({ id: 2, text: "blank" }),
    ],
  });
  const before = readFileSync(file, "utf8");
  for (const args of [
    ["list", "--due-on", "2026-01-31"],
    ["list", "--due-before", "2026-02-01"],
    ["list", "--due-after", "2026-01-30"],
    ["list", "--overdue"],
  ]) {
    const stdout = run(args, file, { today: "2026-02-01" }).stdout;
    shows(stdout, "dated");
    hides(stdout, "blank");
  }
  assert.equal(readFileSync(file, "utf8"), before);
});

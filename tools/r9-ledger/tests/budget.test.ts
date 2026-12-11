import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { budgetStatus } from "../src/budget.ts";
import { USAGE, run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

test("budget status crosses 80 percent, the limit, and beyond in cents", () => {
  assert.equal(budgetStatus(7999, 10000), "under");
  assert.equal(budgetStatus(8000, 10000), "near");
  assert.equal(budgetStatus(9999, 10000), "near");
  assert.equal(budgetStatus(10000, 10000), "at");
  assert.equal(budgetStatus(10001, 10000), "over");
  assert.equal(budgetStatus(0, 10000), "under");
});

test("set stores a monthly limit in cents and replaces the same account and month", () => {
  const file = tempFile();
  assert.equal(cli(["budget", "set", "Expenses:Meals", "2026-02", "50"], file).stdout, "Set Expenses:Meals for 2026-02 to 50.00.");
  assert.deepEqual(load(file), {
    nextId: 1,
    entries: [],
    budgets: [{ account: "Expenses:Meals", month: "2026-02", limit: 5000 }],
  });
  assert.equal(cli(["budget", "set", "  Expenses:Meals  ", "2026-02", "40"], file).code, 0);
  assert.equal(load(file).budgets?.[0].limit, 4000);
  assert.equal(load(file).entries.length, 0);
});

test("list shows spent, remaining, and status, and alerts keeps near, at, and over", () => {
  const file = tempFile();
  cli(["budget", "set", "Expenses:Meals", "2026-01", "100"], file);
  cli(["budget", "set", "Expenses:Rent", "2026-01", "100"], file);
  cli(["budget", "set", "Expenses:Supplies", "2026-01", "100"], file);
  cli(["budget", "set", "Expenses:Travel", "2026-02", "25"], file);
  cli(["add", "2026-01-15", "Lunch", "Expenses:Meals", "Assets:Cash", "80"], file);
  cli(["add", "2026-01-20", "Rent", "Expenses:Rent", "Assets:Cash", "100"], file);
  cli(["add", "2026-01-21", "Paper", "Expenses:Supplies", "Assets:Cash", "100.01"], file);

  const list = cli(["budget", "list"], file).stdout;
  assert.match(list, /2026-01\s+Expenses:Meals\s+100\.00\s+80\.00\s+20\.00\s+near/);
  assert.match(list, /2026-01\s+Expenses:Rent\s+100\.00\s+100\.00\s+0\.00\s+at/);
  assert.match(list, /2026-01\s+Expenses:Supplies\s+100\.00\s+100\.01\s+0\.00\s+over/);
  assert.match(list, /2026-02\s+Expenses:Travel\s+25\.00\s+0\.00\s+25\.00\s+under/);
  assert.ok(list.indexOf("Expenses:Meals") < list.indexOf("Expenses:Rent"));
  assert.ok(list.indexOf("2026-01") < list.lastIndexOf("2026-02"));

  const alerts = cli(["budget", "alerts", "--month", "2026-01"], file);
  assert.equal(alerts.stderr, "");
  assert.equal(alerts.stdout, [
    "Alert: Expenses:Meals is near budget for 2026-01 (spent 80.00, limit 100.00).",
    "Alert: Expenses:Rent is at budget for 2026-01 (spent 100.00, limit 100.00).",
    "Alert: Expenses:Supplies is over budget for 2026-01 (spent 100.01, limit 100.00).",
  ].join("\n"));
  assert.equal(cli(["budget", "alerts", "--month=2026-02"], file).stdout, "No budget alerts.");
});

test("add prints an alert only for a touched account in that month", () => {
  const file = tempFile();
  cli(["budget", "set", "Expenses:Meals", "2026-01", "100"], file);
  cli(["budget", "set", "Assets:Cash", "2026-01", "10"], file);
  const under = cli(["add", "2026-01-10", "Snack", "Expenses:Meals", "Assets:Cash", "79.99"], file);
  assert.equal(under.stdout, "Added #1: Snack (2026-01-10, 79.99)");
  assert.equal(under.stderr, "");

  const near = cli(["add", "2026-01-11", "Tip", "Expenses:Meals", "Equity:Opening", "0.01"], file);
  assert.equal(near.code, 0);
  assert.equal(near.stdout, [
    "Added #2: Tip (2026-01-11, 0.01)",
    "Alert: Expenses:Meals is near budget for 2026-01 (spent 80.00, limit 100.00).",
  ].join("\n"));

  const otherMonth = cli(["add", "2026-02-01", "February", "Expenses:Meals", "Assets:Cash", "50"], file);
  assert.equal(otherMonth.stdout, "Added #3: February (2026-02-01, 50.00)");
});

test("a refund lowers monthly spending and later days in the month still count", () => {
  const file = tempFile();
  cli(["budget", "set", "Expenses:Meals", "2026-01", "100"], file);
  cli(["add", "2026-01-31", "Lunch", "Expenses:Meals", "Assets:Cash", "90"], file);
  cli(["add", "--date", "2026-01-31", "--desc", "Refund", "--credit", "Expenses:Meals", "30", "--debit", "Assets:Cash", "30"], file);
  const list = cli(["budget", "list", "--month", "2026-01"], file).stdout;
  assert.match(list, /Expenses:Meals\s+100\.00\s+60\.00\s+40\.00\s+under/);
  cli(["add", "2026-02-01", "Next", "Expenses:Meals", "Assets:Cash", "50"], file);
  assert.match(cli(["budget"], file).stdout, /Expenses:Meals\s+100\.00\s+60\.00\s+40\.00\s+under/);
});

test("remove deletes one limit and drops the array when none remain", () => {
  const file = tempFile();
  cli(["add", "2026-01-01", "Open", "Assets:Cash", "Equity:Opening", "5"], file);
  cli(["budget", "set", "Expenses:Meals", "2026-01", "10"], file);
  cli(["budget", "set", "Expenses:Rent", "2026-03", "20"], file);
  assert.equal(cli(["budget", "remove", "Expenses:Meals", "2026-01"], file).stdout, "Removed budget for Expenses:Meals in 2026-01.");
  assert.deepEqual(load(file).budgets, [{ account: "Expenses:Rent", month: "2026-03", limit: 2000 }]);
  assert.equal(cli(["budget", "remove", "Expenses:Rent", "2026-03"], file).code, 0);
  assert.equal(load(file).budgets, undefined);
  assert.equal(load(file).entries.length, 1);
  assert.equal("budgets" in JSON.parse(readFileSync(file, "utf8")), false);
});

test("rejected budget edits leave the file untouched", () => {
  const file = tempFile();
  cli(["budget", "set", "Expenses:Meals", "2026-01", "10"], file);
  const before = readFileSync(file, "utf8");
  for (const args of [
    ["budget", "set"],
    ["budget", "set", "Expenses:Meals", "2026-13", "10"],
    ["budget", "set", "---", "2026-01", "10"],
    ["budget", "set", "Expenses:Meals", "2026-01", "0"],
    ["budget", "remove", "Expenses:Meals"],
    ["budget", "list", "2026-01"],
    ["budget", "nope"],
  ]) {
    const res = cli(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.equal(readFileSync(file, "utf8"), before);
  }
  const missing = cli(["budget", "remove", "Expenses:Rent", "2026-01"], file);
  assert.equal(missing.code, 1);
  assert.equal(missing.stderr, "Error: No budget for Expenses:Rent in 2026-01.");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("list and alerts do not create a missing file", () => {
  const file = tempFile();
  assert.equal(cli(["budget"], file).stdout, "No budgets.");
  assert.equal(cli(["budget", "alerts"], file).stdout, "No budget alerts.");
  assert.equal(existsSync(file), false);
});

test("load rejects a budget that breaks the schema and ignores an empty array", () => {
  const bad = tempFile();
  writeFileSync(bad, JSON.stringify({
    nextId: 1,
    entries: [],
    budgets: [
      { account: "Expenses:Meals", month: "2026-01", limit: 100 },
      { account: "Expenses:Meals", month: "2026-01", limit: 200 },
    ],
  }));
  assert.throws(() => load(bad), /duplicate budget for Expenses:Meals in 2026-01/);

  const empty = tempFile();
  writeFileSync(empty, JSON.stringify({ nextId: 1, entries: [], budgets: [] }));
  assert.deepEqual(load(empty), { nextId: 1, entries: [] });

  const broken = tempFile();
  writeFileSync(broken, JSON.stringify({
    nextId: 1,
    entries: [],
    budgets: [{ account: "Expenses:Meals", month: "2026-13", limit: 100 }],
  }));
  assert.throws(() => load(broken), /month must be YYYY-MM/);
});

test("help lists the budget command", () => {
  assert.match(USAGE, /budget set <account> <YYYY-MM> <amount>/);
  assert.match(run(["help"], { env: {} }).stdout, /budget alerts/);
});

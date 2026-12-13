import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { budgetStatus } from "../src/budget.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

test("budget status crosses under, near, at, and over", () => {
  assert.equal(budgetStatus(0, 10000), "under");
  assert.equal(budgetStatus(7999, 10000), "under");
  assert.equal(budgetStatus(8000, 10000), "near");
  assert.equal(budgetStatus(9999, 10000), "near");
  assert.equal(budgetStatus(10000, 10000), "at");
  assert.equal(budgetStatus(10001, 10000), "over");
});

test("set stores a limit and list shows spending", () => {
  const file = tempFile();
  assert.equal(cli(["budget"], file).stdout, "No budgets.");
  assert.equal(existsSync(file), false);
  assert.equal(
    cli(["budget", "set", " Expenses:Meals ", "2026-01", "100"], file).stdout,
    "Set Expenses:Meals for 2026-01 to 100.00.",
  );
  assert.deepEqual(load(file).budgets, [{ account: "Expenses:Meals", month: "2026-01", limit: 10000 }]);
  assert.match(cli(["budget", "list"], file).stdout, /2026-01\s+Expenses:Meals\s+100\.00\s+0\.00\s+100\.00\s+under/);

  const under = cli(["add", "2026-01-10", "Lunch", "Expenses:Meals", "Assets:Cash", "79.99"], file);
  assert.equal(under.stdout, "Added #1: Lunch (2026-01-10, 79.99)");
  const near = cli(["add", "2026-01-11", "Snack", "Expenses:Meals", "Assets:Cash", "0.01"], file);
  assert.equal(near.stdout, [
    "Added #2: Snack (2026-01-11, 0.01)",
    "Alert: Expenses:Meals is near budget for 2026-01 (spent 80.00, limit 100.00).",
  ].join("\n"));
  const at = cli(["add", "2026-01-12", "Dinner", "Expenses:Meals", "Assets:Cash", "20"], file);
  assert.match(at.stdout, /Alert: Expenses:Meals is at budget for 2026-01 \(spent 100\.00, limit 100\.00\)\./);
  const over = cli(["add", "2026-01-13", "Tip", "Expenses:Meals", "Assets:Cash", "0.01"], file);
  assert.match(over.stdout, /is over budget for 2026-01 \(spent 100\.01, limit 100\.00\)\./);
  assert.match(cli(["budget", "alerts"], file).stdout, /spent 100\.01, limit 100\.00/);
  assert.match(cli(["budget", "list"], file).stdout, /0\.00\s+over/);
});

test("a refund lowers spending and an untouched account stays quiet", () => {
  const file = tempFile();
  cli(["budget", "set", "Expenses:Meals", "2026-01", "100"], file);
  cli(["budget", "set", "Expenses:Rent", "2026-01", "50"], file);
  cli(["add", "2026-01-02", "Lunch", "Expenses:Meals", "Assets:Cash", "80"], file);
  const refund = cli(["add", "2026-01-03", "Refund", "Assets:Cash", "Expenses:Meals", "1"], file);
  assert.equal(refund.stdout, "Added #2: Refund (2026-01-03, 1.00)");
  assert.match(cli(["budget", "list", "--month", "2026-01"], file).stdout, /Expenses:Meals\s+100\.00\s+79\.00\s+21\.00\s+under/);
  const rent = cli(["add", "2026-01-04", "January rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  assert.equal(rent.stdout, "Added #3: January rent (2026-01-04, 10.00)");
  assert.equal(cli(["budget", "alerts", "--month=2026-02"], file).stdout, "No budget alerts.");
});

test("replacing and removing a budget keeps the rest of the ledger", () => {
  const file = tempFile();
  cli(["add", "2026-01-01", "Open", "Assets:Cash", "Equity:Opening", "5"], file);
  cli(["budget", "set", "Expenses:Meals", "2026-02", "40"], file);
  cli(["budget", "set", "Expenses:Meals", "2026-02", "50"], file);
  cli(["budget", "set", "Expenses:Rent", "2026-01", "10"], file);
  assert.deepEqual(load(file).budgets, [
    { account: "Expenses:Meals", month: "2026-02", limit: 5000 },
    { account: "Expenses:Rent", month: "2026-01", limit: 1000 },
  ]);
  assert.match(cli(["budget", "list"], file).stdout, /2026-01[\s\S]*2026-02/);
  assert.equal(cli(["budget", "remove", "Expenses:Meals", "2026-02"], file).stdout, "Removed budget for Expenses:Meals in 2026-02.");
  assert.equal(cli(["budget", "remove", "Expenses:Rent", "2026-01"], file).stdout, "Removed budget for Expenses:Rent in 2026-01.");
  assert.equal(load(file).budgets, undefined);
  assert.equal(load(file).entries.length, 1);
  const before = readFileSync(file, "utf8");
  const missing = cli(["budget", "remove", "Expenses:Meals", "2026-02"], file);
  assert.equal(missing.code, 1);
  assert.equal(missing.stderr, "Error: No budget for Expenses:Meals in 2026-02.");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("recurring apply warns when the posted entry reaches its budget", () => {
  const file = tempFile();
  cli(["budget", "set", "Expenses:Rent", "2026-01", "10"], file);
  cli(["recurring", "add", "1", "Monthly rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  assert.equal(cli(["recurring", "apply", "2026-01"], file).stdout, [
    "Applied #1 from recurring #1: Monthly rent (2026-01-01, 10.00)",
    "Alert: Expenses:Rent is at budget for 2026-01 (spent 10.00, limit 10.00).",
  ].join("\n"));
});

test("rejected budget commands do not create or change a file", () => {
  const missing = tempFile();
  assert.equal(cli(["budget", "alerts"], missing).stdout, "No budget alerts.");
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  writeFileSync(file, "{");
  for (const args of [
    ["budget", "set"],
    ["budget", "set", "Expenses:Meals", "2026-13", "10"],
    ["budget", "set", "Expenses:Meals", "2026-01", "0"],
    ["budget", "set", "***", "2026-01", "10"],
    ["budget", "set", "Expenses:Meals", "2026-01", "10", "extra"],
    ["budget", "remove"],
    ["budget", "list", "extra"],
    ["budget", "alerts", "--month", "2026-13"],
    ["budget", "alerts", "--month", "2026-01", "--month", "2026-02"],
    ["budget", "nope"],
  ]) {
    const res = cli(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /^Error: /);
    assert.equal(readFileSync(file, "utf8"), "{");
  }
});

test("load rejects a stored budget that breaks the schema", () => {
  const duplicate = tempFile();
  const budget = { account: "Expenses:Meals", month: "2026-01", limit: 100 };
  writeFileSync(duplicate, JSON.stringify({ nextId: 1, entries: [], budgets: [budget, budget] }));
  assert.throws(() => load(duplicate), /duplicate budget for Expenses:Meals in 2026-01/);

  const zero = tempFile();
  writeFileSync(zero, JSON.stringify({ nextId: 1, entries: [], budgets: [{ ...budget, limit: 0 }] }));
  assert.throws(() => load(zero), /limit must be a positive integer/);

  const empty = tempFile();
  writeFileSync(empty, JSON.stringify({ nextId: 1, entries: [], budgets: [] }));
  assert.equal(load(empty).budgets, undefined);
});

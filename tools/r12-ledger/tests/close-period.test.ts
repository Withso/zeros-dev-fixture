import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { planClose } from "../src/periods.ts";
import { load } from "../src/store.ts";
import type { Entry } from "../src/types.ts";
import { cli, tempFile } from "./helpers.ts";

function header(name: string): string {
  return "id,date,description,account,debit,credit\n" + name;
}

test("close-period moves the month's net loss to retained earnings", () => {
  const file = tempFile();
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], file);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
  const closed = cli(["close-period", "2026-01"], file);
  assert.equal(closed.stdout, "Closed 2026-01 (#4): net loss 699.50 to Equity:Retained.");
  const data = load(file);
  assert.deepEqual(data.closedPeriods, ["2026-01"]);
  assert.equal(data.nextId, 5);
  assert.deepEqual(data.entries[3], {
    id: 4,
    date: "2026-01-31",
    description: "Close 2026-01",
    postings: [
      { account: "Expenses:Rent", debit: 0, credit: 120000 },
      { account: "Income:Services", debit: 50050, credit: 0 },
      { account: "Equity:Retained", debit: 69950, credit: 0 },
    ],
  });
  assert.match(cli(["balance", "--as-of", "2026-01-31"], file).stdout, /Equity:Retained\s+699\.50/);
  assert.doesNotMatch(cli(["balance", "--as-of", "2026-01-31"], file).stdout, /Expenses:Rent|Income:Services/);
  assert.match(cli(["balance"], file).stdout, /Expenses:Meals\s+3\.75/);
});

test("a month with no income or expense activity is closed without an entry", () => {
  const file = tempFile();
  cli(["add", "2026-03-01", "Open", "Assets:Cash", "Equity:Opening", "5"], file);
  assert.equal(
    cli(["close-period", "2026-03", "--equity", "Equity:Current"], file).stdout,
    "Closed 2026-03. No income or expense balances to move.",
  );
  const data = load(file);
  assert.equal(data.entries.length, 1);
  assert.deepEqual(data.closedPeriods, ["2026-03"]);
  assert.equal(data.nextId, 2);
});

test("equal income and expense produce a zero net and no equity posting", () => {
  const file = tempFile();
  cli(["add", "2026-05-01", "Fee", "Expenses:Fees", "Assets:Cash", "10"], file);
  cli(["add", "2026-05-02", "Fee income", "Assets:Cash", "Income:Fees", "10"], file);
  assert.equal(cli(["close-period", "2026-05"], file).stdout, "Closed 2026-05 (#3): net income 0.00.");
  const postings = load(file).entries[2].postings;
  assert.deepEqual(postings.map((posting) => posting.account), ["Expenses:Fees", "Income:Fees"]);
});

test("closed months reject later posts and cannot be closed out of order", () => {
  const file = tempFile();
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  cli(["close-period", "2026-01"], file);
  const before = readFileSync(file, "utf8");
  const earlier = cli(["close-period", "2025-12"], file);
  assert.equal(earlier.code, 1);
  assert.equal(earlier.stderr, "Error: Period 2026-01 is already closed.");
  assert.equal(readFileSync(file, "utf8"), before);

  const again = cli(["close-period", "2026-01"], file);
  assert.equal(again.code, 1);
  assert.match(again.stderr, /Period 2026-01 is already closed/);

  const added = cli(["add", "2026-01-20", "Late", "Expenses:Rent", "Assets:Cash", "1"], file);
  assert.equal(added.code, 1);
  assert.equal(added.stderr, "Error: Period 2026-01 is closed.");
  const reversed = cli(["reverse", "1"], file);
  assert.equal(reversed.code, 1);
  assert.equal(reversed.stderr, "Error: Period 2026-01 is closed.");
  const moved = cli(["reverse", "1", "--date", "2026-04-01", "--desc", "Void"], file);
  assert.equal(moved.code, 0, moved.stderr);

  cli(["recurring", "add", "1", "Rent", "Expenses:Rent", "Assets:Cash", "4"], file);
  const apply = cli(["recurring", "apply", "2026-01"], file);
  assert.equal(apply.code, 1);
  assert.equal(apply.stderr, "Error: Period 2026-01 is closed.");

  const csv = tempFile("closed.csv");
  writeFileSync(csv, header("1,2026-01-21,Late,Expenses:Rent,1.00,0.00\n1,2026-01-21,Late,Assets:Cash,0.00,1.00\n"));
  const imported = cli(["import", csv], file);
  assert.equal(imported.code, 1);
  assert.match(imported.stderr, /Period 2026-01 is closed/);
  assert.equal(load(file).entries.some((entry) => entry.description === "Late"), false);
});

test("a closing entry cannot exceed 20 postings", () => {
  const entries: Entry[] = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1,
    date: "2026-06-01",
    description: `Item ${index}`,
    postings: [
      { account: `Expenses:E${index}`, debit: 100, credit: 0 },
      { account: "Assets:Cash", debit: 0, credit: 100 },
    ],
  }));
  assert.throws(() => planClose(entries, "2026-06", "Equity:Retained"), /at most 20/);
});

test("rejected close arguments leave a corrupt file unchanged", () => {
  const file = tempFile();
  writeFileSync(file, "{");
  for (const args of [
    ["close-period"],
    ["close-period", "2026-13"],
    ["close-period", "2026-01", "2026-02"],
    ["close-period", "2026-01", "--equity", "Income:Sales"],
    ["close-period", "2026-01", "--equity", "Expenses:Rent"],
    ["close-period", "--equity"],
    ["close-period", "2026-01", "--equity", "Equity:A", "--equity", "Equity:B"],
  ]) {
    const res = cli(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /^Error: /);
    assert.equal(readFileSync(file, "utf8"), "{");
  }
});

test("load rejects a closed-period list that is not distinct months", () => {
  const bad = tempFile();
  writeFileSync(bad, JSON.stringify({ nextId: 1, entries: [], closedPeriods: ["2026-13"] }));
  assert.throws(() => load(bad), /closedPeriods\[0\] must be YYYY-MM/);
  const duplicate = tempFile();
  writeFileSync(duplicate, JSON.stringify({ nextId: 1, entries: [], closedPeriods: ["2026-01", "2026-01"] }));
  assert.throws(() => load(duplicate), /duplicate closed period 2026-01/);
  const empty = tempFile();
  writeFileSync(empty, JSON.stringify({ nextId: 1, entries: [], closedPeriods: [] }));
  assert.equal(load(empty).closedPeriods, undefined);
});

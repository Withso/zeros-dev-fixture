import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

function book(): string {
  const file = tempFile("ledger.json");
  cli(["add", "2026-01-01", "Opening balance", "Assets:Cash", "Equity:Opening", "5000"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], file);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
  return file;
}

test("close-period carries month-end balances forward", () => {
  const file = book();
  const before = cli(["balance"], file).stdout;
  const closed = cli(["close-period", "2026-01"], file);
  assert.equal(closed.code, 0, closed.stderr);
  assert.match(closed.stdout, /^Closed 2026-01\. Carried 4 accounts forward to 2026-02-01\./);
  assert.match(closed.stdout, /Assets:Cash\s+4300\.50/);
  assert.match(closed.stdout, /Equity:Opening\s+5000\.00/);
  assert.match(closed.stdout, /Expenses:Rent\s+1200\.00/);
  assert.match(closed.stdout, /Income:Services\s+500\.50/);
  assert.doesNotMatch(closed.stdout, /Meals/);
  assert.equal(cli(["balance"], file).stdout, before);
  assert.equal(cli(["balance", "--as-of", "2026-01-31"], file).stdout.includes("4300.50"), true);
  assert.match(cli(["report", "2026-01"], file).stdout, /Opening balance/);
  const data = load(file);
  assert.deepEqual(data.closedPeriods?.map((period) => period.month), ["2026-01"]);
  assert.equal(data.entries.length, 4);
});

test("a carried balance ignores later edits inside the closed month", () => {
  const file = book();
  cli(["close-period", "2026-01"], file);
  const data = JSON.parse(readFileSync(file, "utf8")) as {
    entries: Array<{ postings: Array<{ debit: number; credit: number }> }>;
  };
  data.entries[0].postings[0].debit = 100;
  data.entries[0].postings[1].credit = 100;
  writeFileSync(file, JSON.stringify(data));
  const carried = cli(["balance", "--as-of", "2026-02-01"], file);
  assert.equal(carried.code, 0, carried.stderr);
  assert.match(carried.stdout, /Assets:Cash\s+4296\.75/);
  assert.match(carried.stdout, /Expenses:Meals\s+3\.75/);
});

test("a closed month rejects new entries and edits", () => {
  const file = book();
  cli(["close-period", "2026-01"], file);
  const before = readFileSync(file, "utf8");
  const added = cli(["add", "2026-01-20", "Late fee", "Expenses:Fees", "Assets:Cash", "10"], file);
  assert.equal(added.code, 1);
  assert.equal(added.stderr, "Error: Period 2026-01 is closed.");
  const earlier = cli(["add", "2025-12-31", "Backdated", "Expenses:Fees", "Assets:Cash", "10"], file);
  assert.equal(earlier.stderr, "Error: Period 2026-01 is already closed.");
  const csv = tempFile("edit.csv");
  writeFileSync(csv, [
    "id,date,description,account,debit,credit",
    "1,2026-01-01,Opening balance,Assets:Cash,1.00,0.00",
    "1,2026-01-01,Opening balance,Equity:Opening,0.00,1.00",
  ].join("\n"));
  const edited = cli(["import", csv], file);
  assert.equal(edited.code, 1);
  assert.equal(edited.stderr, "Error: Entry #1 is in closed period 2026-01 and cannot be edited.");
  const fresh = tempFile("new.csv");
  writeFileSync(fresh, [
    "id,date,description,account,debit,credit",
    "9,2026-01-20,Late fee,Expenses:Fees,10.00,0.00",
    "9,2026-01-20,Late fee,Assets:Cash,0.00,10.00",
  ].join("\n"));
  assert.equal(cli(["import", fresh], file).stderr, "Error: Period 2026-01 is closed.");
  assert.equal(readFileSync(file, "utf8"), before);
  const february = cli(["add", "2026-02-02", "Stamps", "Expenses:Office", "Assets:Cash", "2"], file);
  assert.equal(february.code, 0, february.stderr);
  assert.match(cli(["balance"], file).stdout, /Expenses:Office\s+2\.00/);
});

test("recurring apply cannot post into a closed month", () => {
  const file = tempFile("ledger.json");
  cli(["recurring", "add", "monthly", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "40"], file);
  cli(["close-period", "2026-01"], file);
  const before = readFileSync(file, "utf8");
  const blocked = cli(["recurring", "apply", "2026-02-15"], file);
  assert.equal(blocked.code, 1);
  assert.equal(blocked.stderr, "Error: Period 2026-01 is closed.");
  assert.equal(readFileSync(file, "utf8"), before);

  const open = tempFile("open.json");
  cli(["recurring", "add", "monthly", "2026-01-31", "Rent", "Expenses:Rent", "Assets:Cash", "40"], open);
  cli(["recurring", "apply", "2026-01-31"], open);
  cli(["close-period", "2026-01"], open);
  const applied = cli(["recurring", "apply", "2026-02-28"], open);
  assert.equal(applied.code, 0, applied.stderr);
  assert.match(applied.stdout, /Skipped recurring #1 on 2026-01-31/);
  assert.match(applied.stdout, /Applied #2 from recurring #1: Rent \(2026-02-28, 40\.00\)/);
});

test("months close in order and a second close is refused", () => {
  const file = book();
  const before = readFileSync(file, "utf8");
  const skipped = cli(["close-period", "2026-03"], file);
  assert.equal(skipped.code, 1);
  assert.equal(skipped.stderr, "Error: Close 2026-01 before 2026-03.");
  assert.equal(readFileSync(file, "utf8"), before);
  cli(["close-period", "2026-01"], file);
  const again = cli(["close-period", "2026-01"], file);
  assert.equal(again.stderr, "Error: Period 2026-01 is already closed.");
  cli(["close-period", "2026-02"], file);
  const backward = cli(["close-period", "2026-01"], file);
  assert.equal(backward.stderr, "Error: Period 2026-01 is already closed.");
  assert.deepEqual(load(file).closedPeriods?.map((period) => period.month), ["2026-01", "2026-02"]);
  const later = tempFile("later.json");
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], later);
  cli(["close-period", "2026-02"], later);
  const saved = readFileSync(later, "utf8");
  assert.equal(cli(["close-period", "2026-01"], later).stderr, "Error: Period 2026-02 is already closed.");
  assert.equal(readFileSync(later, "utf8"), saved);
});

test("an empty month and a wash can be closed", () => {
  const empty = tempFile("empty.json");
  const closed = cli(["close-period", "2026-06"], empty);
  assert.equal(closed.stdout, "Closed 2026-06. No balances to carry forward.");
  assert.equal(cli(["balance"], empty).stdout, "No entries.");
  assert.equal(cli(["add", "2026-06-02", "Late", "Expenses:Fees", "Assets:Cash", "1"], empty).code, 1);
  assert.equal(cli(["add", "2026-07-01", "Next", "Expenses:Fees", "Assets:Cash", "1"], empty).code, 0);

  const wash = tempFile("wash.json");
  cli(["add", "2026-05-01", "Open", "Assets:Cash", "Equity:Opening", "10"], wash);
  cli(["add", "2026-05-02", "Reverse", "Equity:Opening", "Assets:Cash", "10"], wash);
  assert.equal(cli(["balance"], wash).stdout, "No open balances.");
  assert.equal(cli(["close-period", "2026-05"], wash).stdout, "Closed 2026-05. No balances to carry forward.");
  assert.equal(cli(["balance"], wash).stdout, "No open balances.");
});

test("February 29 is included in the carried balance", () => {
  const file = tempFile("leap.json");
  cli(["add", "2024-02-29", "Leap", "Assets:Cash", "Equity:Opening", "10"], file);
  cli(["add", "2024-03-01", "March", "Expenses:Fees", "Assets:Cash", "1"], file);
  const closed = cli(["close-period", "2024-02"], file);
  assert.match(closed.stdout, /Carried 2 accounts forward to 2024-03-01/);
  assert.match(closed.stdout, /Assets:Cash\s+10\.00/);
  assert.doesNotMatch(closed.stdout, /Fees/);
  const march = cli(["balance", "--as-of", "2024-03-01"], file).stdout;
  assert.match(march, /Assets:Cash\s+9\.00/);
  assert.match(march, /Expenses:Fees\s+1\.00/);
});

test("more accounts than one entry can hold are carried forward", () => {
  const file = tempFile("wide.json");
  for (let index = 0; index < 11; index++) {
    const added = cli(["add", "2026-01-02", `Item ${index}`, `Expenses:E${index}`, `Assets:A${index}`, "1"], file);
    assert.equal(added.code, 0, added.stderr);
  }
  const closed = cli(["close-period", "2026-01"], file);
  assert.equal(closed.code, 0, closed.stderr);
  assert.match(closed.stdout, /Carried 22 accounts forward to 2026-02-01/);
});

test("a bad month exits before a corrupt file is read", () => {
  const file = tempFile("broken.json");
  writeFileSync(file, "{");
  const res = cli(["close-period", "2026-13"], file);
  assert.equal(res.code, 2);
  assert.match(res.stderr, /Invalid month "2026-13"/);
  assert.equal(readFileSync(file, "utf8"), "{");
  assert.equal(cli(["close-period"], file).code, 2);
  const missing = tempFile("missing.json");
  assert.equal(cli(["close-period", "nope"], missing).code, 2);
  assert.equal(existsSync(missing), false);
});

test("load rejects a broken closed period", () => {
  const file = tempFile("schema.json");
  writeFileSync(file, JSON.stringify({ nextId: 1, entries: [], closedPeriods: ["2026-01"] }));
  assert.throws(() => load(file), /closedPeriods\[0\] is not an object/);
  writeFileSync(file, JSON.stringify({
    nextId: 1,
    entries: [],
    closedPeriods: [{ month: "2026-13", balances: [] }],
  }));
  assert.throws(() => load(file), /closedPeriods\[0\]\.month must be YYYY-MM/);
  writeFileSync(file, JSON.stringify({
    nextId: 1,
    entries: [],
    closedPeriods: [
      { month: "2026-01", balances: [] },
      { month: "2026-01", balances: [] },
    ],
  }));
  assert.throws(() => load(file), /duplicate closed period 2026-01/);
  writeFileSync(file, JSON.stringify({
    nextId: 1,
    entries: [],
    closedPeriods: [{
      month: "2026-01",
      balances: [
        { account: "Assets:Cash", debit: 100, credit: 0 },
        { account: "Equity:Opening", debit: 0, credit: 50 },
      ],
    }],
  }));
  assert.throws(() => load(file), /debits \(1\.00\) must equal credits \(0\.50\)/);
  writeFileSync(file, JSON.stringify({ nextId: 1, entries: [], closedPeriods: [] }));
  assert.equal(load(file).closedPeriods, undefined);
});

test("help lists close-period", () => {
  assert.match(USAGE, /close-period <YYYY-MM>/);
});

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { roundHalfUp } from "../src/stats.ts";
import { cli, tempFile } from "./helpers.ts";

function book(): string {
  const file = tempFile("ledger.json");
  cli(["add", "2026-01-01", "Opening balance", "Assets:Cash", "Equity:Opening", "5000"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], file);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
  return file;
}

test("stats summarizes each account in an inclusive date range", () => {
  const file = book();
  const before = readFileSync(file, "utf8");
  const january = cli(["stats", "--from", "2026-01-01", "--to", "2026-01-31"], file);
  assert.equal(january.code, 0, january.stderr);
  assert.match(january.stdout, /Assets:Cash\s+3\s+5500\.50\s+1200\.00\s+2233\.50\s+#1 Opening balance \(2026-01-01, 5000\.00 DR\)/);
  assert.match(january.stdout, /Equity:Opening\s+1\s+0\.00\s+5000\.00\s+5000\.00\s+#1 Opening balance \(2026-01-01, 5000\.00 CR\)/);
  assert.match(january.stdout, /Expenses:Rent\s+1\s+1200\.00\s+0\.00\s+1200\.00\s+#2 January rent \(2026-01-15, 1200\.00 DR\)/);
  assert.match(january.stdout, /Income:Services\s+1\s+0\.00\s+500\.50\s+500\.50\s+#3 Consulting \(2026-01-31, 500\.50 CR\)/);
  assert.doesNotMatch(january.stdout, /Coffee|Meals/);
  assert.equal(readFileSync(file, "utf8"), before);
  const all = cli(["stats"], file).stdout;
  assert.match(all, /Assets:Cash\s+4\s+5500\.50\s+1203\.75\s+1676\.06\s+#1 Opening balance \(2026-01-01, 5000\.00 DR\)/);
  assert.match(all, /Expenses:Meals\s+1\s+3\.75\s+0\.00\s+3\.75\s+#4 Coffee \(2026-02-01, 3\.75 DR\)/);
});

test("stats --json rounds the average half up and keeps the earlier tie", () => {
  const file = tempFile("ledger.json");
  cli(["add", "2026-04-01", "First", "Expenses:Supplies", "Assets:Cash", "1.00"], file);
  cli(["add", "2026-04-02", "Second", "Expenses:Supplies", "Assets:Cash", "1.01"], file);
  cli(["add", "2026-04-03", "Tie", "Expenses:Fees", "Assets:Cash", "5"], file);
  cli(["add", "2026-04-04", "Later tie", "Expenses:Fees", "Assets:Cash", "5"], file);
  cli(["add", "2026-05-01", "Outside", "Expenses:Supplies", "Assets:Cash", "9"], file);
  const res = cli(["stats", "--from=2026-04-01", "--to=2026-04-30", "--json"], file);
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout), {
    from: "2026-04-01",
    to: "2026-04-30",
    accounts: [
      {
        account: "Assets:Cash",
        count: 4,
        totalDebit: "0.00",
        totalCredit: "12.01",
        average: "3.00",
        largest: {
          id: 3,
          date: "2026-04-03",
          description: "Tie",
          amount: "5.00",
          side: "credit",
        },
      },
      {
        account: "Expenses:Fees",
        count: 2,
        totalDebit: "10.00",
        totalCredit: "0.00",
        average: "5.00",
        largest: {
          id: 3,
          date: "2026-04-03",
          description: "Tie",
          amount: "5.00",
          side: "debit",
        },
      },
      {
        account: "Expenses:Supplies",
        count: 2,
        totalDebit: "2.01",
        totalCredit: "0.00",
        average: "1.01",
        largest: {
          id: 2,
          date: "2026-04-02",
          description: "Second",
          amount: "1.01",
          side: "debit",
        },
      },
    ],
  });
  assert.equal(roundHalfUp(201, 2), 101);
});

test("stats does not create a missing file and rejects a reversed range", () => {
  const missing = tempFile("missing.json");
  const empty = cli(["stats", "--json"], missing);
  assert.equal(empty.code, 0, empty.stderr);
  assert.deepEqual(JSON.parse(empty.stdout), { accounts: [] });
  assert.equal(existsSync(missing), false);
  assert.equal(cli(["stats", "--to", "2026-01-31"], missing).stdout, "No entries on or before 2026-01-31.");
  const file = book();
  const reversed = cli(["stats", "--from", "2026-02-01", "--to", "2026-01-01"], file);
  assert.equal(reversed.code, 2);
  assert.match(reversed.stderr, /--from cannot be after --to/);
  assert.equal(cli(["stats", "--from", "2026-02-31"], file).code, 2);
  assert.equal(cli(["stats", "--json", "--json"], file).code, 2);
  assert.equal(cli(["stats", "--from", "2026-03-01", "--to", "2026-03-31"], file).stdout, "No entries from 2026-03-01 to 2026-03-31.");
});

test("closed months stay in the entry stats", () => {
  const file = book();
  cli(["close-period", "2026-01"], file);
  const january = cli(["stats", "--from", "2026-01-01", "--to=2026-01-31", "--json"], file);
  const parsed = JSON.parse(january.stdout) as { accounts: Array<{ account: string; largest: { id: number } }> };
  const rent = parsed.accounts.find((row) => row.account === "Expenses:Rent");
  assert.equal(rent?.largest.id, 2);
});

test("help lists stats", () => {
  assert.match(USAGE, /stats \[--from <YYYY-MM-DD>\] \[--to <YYYY-MM-DD>\] \[--json\]/);
});

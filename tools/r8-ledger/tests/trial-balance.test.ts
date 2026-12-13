import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { detailedTrialBalance } from "../src/ledger.ts";
import { cli, tempFile } from "./helpers.ts";

function seed(file: string) {
  cli(["add", "2026-01-01", "Opening", "Assets:Cash", "Equity:Opening", "100"], file);
  cli(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "40"], file);
  cli(["add", "2026-01-31", "Refund", "Assets:Cash", "Expenses:Rent", "10"], file);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "5"], file);
}

test("detailed trial balance keeps gross totals and a signed balance", () => {
  const file = tempFile();
  seed(file);
  const january = detailedTrialBalance(
    // loaded through the command below; this checks the pure totals for the same story
    [
      { id: 1, date: "2026-01-01", description: "Opening", postings: [
        { account: "Assets:Cash", debit: 10000, credit: 0 },
        { account: "Equity:Opening", debit: 0, credit: 10000 },
      ] },
      { id: 2, date: "2026-01-15", description: "Rent", postings: [
        { account: "Expenses:Rent", debit: 4000, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 4000 },
      ] },
      { id: 3, date: "2026-01-31", description: "Refund", postings: [
        { account: "Assets:Cash", debit: 1000, credit: 0 },
        { account: "Expenses:Rent", debit: 0, credit: 1000 },
      ] },
    ],
    "2026-01-31",
  );
  assert.equal(january.considered, 3);
  assert.deepEqual(january.rows, [
    { account: "Assets:Cash", debit: 11000, credit: 4000, balance: 7000 },
    { account: "Equity:Opening", debit: 0, credit: 10000, balance: -10000 },
    { account: "Expenses:Rent", debit: 4000, credit: 1000, balance: 3000 },
  ]);
  assert.equal(january.totalDebit, 15000);
  assert.equal(january.totalCredit, 15000);
});

test("trial-balance lists debits, credits, and balance as of an inclusive date", () => {
  const file = tempFile();
  assert.equal(existsSync(file), false);
  assert.equal(cli(["trial-balance", "2026-01-31"], file).stdout, "No entries on or before 2026-01-31.");
  assert.equal(existsSync(file), false);

  seed(file);
  const before = readFileSync(file, "utf8");
  const january = cli(["trial-balance", "2026-01-31"], file);
  assert.equal(january.code, 0);
  assert.equal(january.stderr, "");
  assert.match(january.stdout, /Assets:Cash\s+110\.00\s+40\.00\s+70\.00 DR/);
  assert.match(january.stdout, /Equity:Opening\s+0\.00\s+100\.00\s+100\.00 CR/);
  assert.match(january.stdout, /Expenses:Rent\s+40\.00\s+10\.00\s+30\.00 DR/);
  assert.doesNotMatch(january.stdout, /Expenses:Meals|5\.00 DR/);
  assert.match(january.stdout, /Total\s+150\.00\s+150\.00\s+0\.00$/);
  assert.equal(readFileSync(file, "utf8"), before);

  const mid = cli(["trial-balance", "--as-of", "2026-01-15"], file).stdout;
  assert.match(mid, /Assets:Cash\s+100\.00\s+40\.00\s+60\.00 DR/);
  assert.doesNotMatch(mid, /70\.00 DR|Expenses:Meals/);
  assert.match(cli(["trial-balance", "--as-of=2026-01-01"], file).stdout, /Assets:Cash\s+100\.00\s+0\.00\s+100\.00 DR/);
  assert.equal(cli(["trial-balance", "2025-12-31"], file).stdout, "No entries on or before 2025-12-31.");
});

test("a zero net still lists both totals", () => {
  const file = tempFile();
  cli(["add", "2026-05-01", "Wash", "Assets:Cash", "Assets:Cash", "10"], file);
  const stdout = cli(["trial-balance", "2026-05-01"], file).stdout;
  assert.match(stdout, /Assets:Cash\s+10\.00\s+10\.00\s+0\.00$/m);
  assert.match(stdout, /Total\s+10\.00\s+10\.00\s+0\.00$/);
});

test("cents stay exact in the trial balance", () => {
  const file = tempFile();
  cli(["add", "2026-06-01", "A", "Assets:Cash", "Equity:Opening", "0.10"], file);
  cli(["add", "2026-06-02", "B", "Assets:Cash", "Equity:Opening", "0.20"], file);
  const stdout = cli(["trial-balance", "2026-06-02"], file).stdout;
  assert.match(stdout, /Assets:Cash\s+0\.30\s+0\.00\s+0\.30 DR/);
  assert.doesNotMatch(stdout, /0\.3000/);
});

test("a bad date is rejected before the ledger is read", () => {
  const file = tempFile();
  writeFileSync(file, "{");
  const res = cli(["trial-balance", "2026-02-31"], file);
  assert.equal(res.code, 2);
  assert.equal(res.stdout, "");
  assert.match(res.stderr, /That calendar date does not exist/);
  assert.equal(readFileSync(file, "utf8"), "{");
  assert.equal(cli(["trial-balance"], file).stderr, "Error: trial-balance requires a date (YYYY-MM-DD).");
  assert.match(cli(["trial-balance", "2026-01-01", "2026-01-02"], file).stderr, /single date/);
  assert.equal(readFileSync(file, "utf8"), "{");
});

test("help lists trial-balance", () => {
  assert.match(USAGE, /trial-balance <YYYY-MM-DD>/);
});

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { matchLines } from "../src/reconcile.ts";
import { cli, tempFile } from "./helpers.ts";

const header = "date,description,amount";

function statement(text: string, name = "bank.csv"): string {
  const file = tempFile(name);
  writeFileSync(file, text);
  return file;
}

test("identical amounts on one date match one to one", () => {
  const result = matchLines(
    [
      { id: 1, date: "2026-01-15", description: "Rent", amount: -120000 },
      { id: 2, date: "2026-01-15", description: "Rent again", amount: -120000 },
    ],
    [
      { line: 2, date: "2026-01-15", description: "ACH RENT", amount: -120000 },
    ],
  );
  assert.equal(result.matched, 1);
  assert.deepEqual(result.unmatchedLedger.map((line) => line.id), [2]);
  assert.deepEqual(result.unmatchedStatement, []);
});

test("reconcile lists unmatched ledger and statement lines", () => {
  const ledger = tempFile("ledger.json");
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], ledger);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], ledger);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], ledger);
  const before = readFileSync(ledger, "utf8");
  const csv = statement([
    header,
    "2026-01-15,ACH RENT,-1200.00",
    "2026-01-20,BANK FEE,-15.00",
    '2026-01-31,"Client, January",500.50',
  ].join("\n"));
  const january = cli(["reconcile", "Assets:Cash", csv, "--from", "2026-01-01", "--to", "2026-01-31"], ledger);
  assert.equal(january.code, 0, january.stderr);
  assert.match(january.stdout, /^Reconciled 2 lines\./);
  assert.match(january.stdout, /Unmatched statement/);
  assert.match(january.stdout, /3\s+2026-01-20\s+15\.00 CR\s+BANK FEE/);
  assert.doesNotMatch(january.stdout, /Unmatched ledger\n|January rent|Consulting|Coffee/);
  assert.equal(readFileSync(ledger, "utf8"), before);

  const open = cli(["reconcile", "Assets: Cash", csv], ledger);
  assert.match(open.stdout, /Unmatched ledger/);
  assert.match(open.stdout, /3\s+2026-02-01\s+3\.75 CR\s+Coffee/);
  assert.match(open.stdout, /15\.00 CR\s+BANK FEE/);
  assert.doesNotMatch(open.stdout, /January rent|Consulting/);
});

test("a fully matched account reports no unmatched entries", () => {
  const ledger = tempFile("ledger.json");
  cli(["add", "2026-03-01", "Deposit", "Assets:Cash", "Income:Services", "25"], ledger);
  const csv = statement([header, "2026-03-01,DEP,25.00"].join("\n"), "full.csv");
  assert.equal(
    cli(["reconcile", "Assets:Cash", csv], ledger).stdout,
    "Reconciled 1 line. No unmatched entries.",
  );
});

test("a bad statement row names its line and does not create a ledger", () => {
  const ledger = tempFile("ledger.json");
  const csv = statement([
    header,
    "2026-02-31,Fee,-1.00",
    "2026-01-02,Zero,0.00",
  ].join("\n"), "bad.csv");
  const res = cli(["reconcile", "Assets:Cash", csv], ledger);
  assert.equal(res.code, 1);
  assert.equal(res.stdout, "");
  assert.match(res.stderr, new RegExp(`${csv.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: line 2: Invalid date "2026-02-31"`));
  assert.equal(existsSync(ledger), false);
  assert.equal(cli(["reconcile", "Assets:Cash"], ledger).code, 2);
});

test("other accounts are ignored and the window drops outside rows", () => {
  const ledger = tempFile("ledger.json");
  cli(["add", "2026-01-10", "Rent", "Expenses:Rent", "Assets:Cash", "40"], ledger);
  cli(["add", "2026-02-01", "Deposit", "Assets:Cash", "Income:Services", "10"], ledger);
  const csv = statement([
    header,
    "2026-01-10,RENT,-40.00",
    "2026-01-10,EXTRA,-5.00",
    "2026-02-01,DEP,10.00",
  ].join("\n"), "window.csv");
  const january = cli(["reconcile", "Assets:Cash", csv, "--from=2026-01-01", "--to=2026-01-31"], ledger).stdout;
  assert.match(january, /^Reconciled 1 line\./);
  assert.match(january, /Unmatched ledger: none\./);
  assert.match(january, /3\s+2026-01-10\s+5\.00 CR\s+EXTRA/);
  assert.doesNotMatch(january, /Deposit|DEP/);
});

test("help lists reconcile", () => {
  assert.match(USAGE, /reconcile <account> <statement\.csv>/);
});

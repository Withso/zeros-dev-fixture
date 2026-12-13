import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

function book(): string {
  const file = tempFile("ledger.json");
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "40"], file);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3"], file);
  cli(["budget", "set", "Expenses:Rent", "2026-01", "50"], file);
  cli(["budget", "set", "Expenses:Meals", "2026-02", "20"], file);
  cli(["recurring", "add", "1", "Rent", "Expenses:Rent", "Assets:Cash", "40"], file);
  cli(["recurring", "add", "2", "Allowance", "Assets:Cash", "Income:Gift", "5"], file);
  return file;
}

test("export-json round-trips the full ledger through import", () => {
  const file = book();
  cli(["close-period", "2026-01"], file);
  const exported = cli(["export-json"], file);
  assert.equal(exported.code, 0, exported.stderr);
  assert.equal(exported.stdout, readFileSync(file, "utf8").trimEnd());
  const copy = tempFile("copy.json");
  const json = tempFile("ledger-export.json");
  writeFileSync(json, exported.stdout);
  const imported = cli(["import", json], copy);
  assert.equal(imported.stdout, "Imported 3 entries.");
  assert.deepEqual(load(copy), load(file));
});

test("export-json --since and --until keep an inclusive date range", () => {
  const file = book();
  cli(["close-period", "2026-01"], file);
  const ranged = cli(["export-json", "--since", "2026-02-01", "--until=2026-02-28"], file);
  assert.equal(ranged.code, 0, ranged.stderr);
  const parsed = JSON.parse(ranged.stdout) as {
    nextId: number;
    entries: Array<{ date: string; description: string }>;
    budgets?: Array<{ month: string }>;
    recurring?: unknown;
    closedPeriods?: unknown;
  };
  assert.deepEqual(parsed.entries.map((entry) => entry.description), ["Coffee"]);
  assert.deepEqual(parsed.budgets?.map((budget) => budget.month), ["2026-02"]);
  assert.equal(parsed.recurring, undefined);
  assert.equal(parsed.closedPeriods, undefined);
  assert.equal(parsed.nextId, load(file).nextId);
  const copy = tempFile("copy.json");
  const json = tempFile("february.json");
  writeFileSync(json, ranged.stdout);
  assert.equal(cli(["import", json], copy).stdout, "Imported 1 entry.");
  assert.deepEqual(load(copy).entries.map((entry) => entry.date), ["2026-02-01"]);
  assert.equal(cli(["export-json", "--since", "2026-03-01", "--until", "2026-02-01"], file).code, 2);
  const missing = tempFile("missing.json");
  assert.equal(cli(["export-json"], missing).code, 0);
  assert.equal(existsSync(missing), false);
});

test("import appends JSON entries and refuses an id that already exists", () => {
  const ledger = tempFile("ledger.json");
  cli(["add", "2026-04-01", "Opening", "Assets:Cash", "Equity:Opening", "10"], ledger);
  const json = tempFile("more.json");
  writeFileSync(json, JSON.stringify({
    nextId: 3,
    entries: [{
      id: 2,
      date: "2026-04-02",
      description: "Stamps",
      postings: [
        { account: "Expenses:Office", debit: 200, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 200 },
      ],
    }],
  }));
  assert.equal(cli(["import", json], ledger).stdout, "Imported 1 entry.");
  assert.deepEqual(load(ledger).entries.map((entry) => entry.id), [1, 2]);
  const before = readFileSync(ledger, "utf8");
  const again = cli(["import", json], ledger);
  assert.equal(again.code, 1);
  assert.equal(again.stderr, "Error: Entry id 2 already exists.");
  assert.equal(readFileSync(ledger, "utf8"), before);
});

test("a JSON entry in a closed month leaves the ledger unchanged", () => {
  const ledger = tempFile("ledger.json");
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "10"], ledger);
  cli(["close-period", "2026-01"], ledger);
  const before = readFileSync(ledger, "utf8");
  const json = tempFile("late.json");
  writeFileSync(json, JSON.stringify({
    nextId: 9,
    entries: [{
      id: 8,
      date: "2026-01-20",
      description: "Late",
      postings: [
        { account: "Expenses:Rent", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }],
  }));
  const res = cli(["import", json], ledger);
  assert.equal(res.code, 1);
  assert.match(res.stderr, /Period 2026-01 is closed/);
  assert.equal(readFileSync(ledger, "utf8"), before);
});

test("help lists export-json", () => {
  assert.match(USAGE, /export-json \[--since <YYYY-MM-DD>\] \[--until <YYYY-MM-DD>\]/);
});

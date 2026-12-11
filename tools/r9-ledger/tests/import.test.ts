import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

const header = "id,date,description,account,debit,credit";

function csvFile(text: string, name = "entries.csv"): string {
  const file = tempFile(name);
  writeFileSync(file, text);
  return file;
}

test("import round-trips an export, including quoted fields and original ids", () => {
  const source = tempFile("source.json");
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], source);
  cli(["add", "2026-01-15", 'Say "hi", pal', "Assets:Cash, Main", "Income:Services", "1"], source);
  const exported = cli(["export"], source).stdout;
  const csv = csvFile(`${exported}\n`);
  const copy = tempFile("copy.json");
  assert.deepEqual(cli(["import", csv], copy), { code: 0, stdout: "Imported 2 entries.", stderr: "" });
  assert.equal(cli(["export"], copy).stdout, exported);
  assert.deepEqual(
    load(copy).entries.map((entry) => [entry.id, entry.date, entry.description, entry.postings]),
    [
      [2, "2026-01-15", 'Say "hi", pal', [
        { account: "Assets:Cash, Main", debit: 100, credit: 0 },
        { account: "Income:Services", debit: 0, credit: 100 },
      ]],
      [1, "2026-02-01", "Coffee", [
        { account: "Expenses:Meals", debit: 375, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 375 },
      ]],
    ],
  );
  assert.equal(load(copy).nextId, 3);
});

test("an unbalanced entry is rejected by line number and does not change the ledger", () => {
  const ledger = tempFile("ledger.json");
  cli(["add", "2026-01-01", "Open", "Assets:Cash", "Equity:Opening", "5"], ledger);
  const before = readFileSync(ledger, "utf8");
  const csv = csvFile([
    header,
    "9,2026-01-15,Rent,Expenses:Rent,10.00,0.00",
    "9,2026-01-15,Rent,Assets:Cash,0.00,9.00",
  ].join("\n"));
  const res = cli(["import", csv], ledger);
  assert.equal(res.code, 1);
  assert.equal(res.stdout, "");
  assert.equal(res.stderr, `Error: ${csv}: line 3: Debits (10.00) must equal credits (9.00).`);
  assert.equal(readFileSync(ledger, "utf8"), before);
});

test("a one-sided row is unbalanced and a header-only file creates nothing", () => {
  const ledger = tempFile("ledger.json");
  const oneRow = csvFile([
    header,
    "1,2026-01-15,Rent,Expenses:Rent,10.00,0.00",
  ].join("\n"), "one.csv");
  const res = cli(["import", oneRow], ledger);
  assert.equal(res.code, 1);
  assert.match(res.stderr, /line 2: Debits \(10\.00\) must equal credits \(0\.00\)/);
  assert.equal(existsSync(ledger), false);

  const headerOnly = csvFile(`${header}\n`, "header.csv");
  assert.equal(cli(["import", headerOnly], ledger).stdout, "Imported 0 entries.");
  assert.equal(existsSync(ledger), false);
});

test("import appends new ids and refuses an id that already exists", () => {
  const ledger = tempFile("ledger.json");
  cli(["add", "2026-03-01", "Existing", "Assets:Cash", "Equity:Opening", "5"], ledger);
  const csv = csvFile([
    header,
    "1,2026-04-01,Clash,Expenses:Rent,1.00,0.00",
    "1,2026-04-01,Clash,Assets:Cash,0.00,1.00",
  ].join("\n"));
  const before = readFileSync(ledger, "utf8");
  const clash = cli(["import", csv], ledger);
  assert.equal(clash.code, 1);
  assert.equal(clash.stderr, "Error: Entry id 1 already exists.");
  assert.equal(readFileSync(ledger, "utf8"), before);

  const fresh = csvFile([
    header,
    "4,2026-04-02,Later,Expenses:Rent,2.00,0.00",
    "4,2026-04-02,Later,Assets:Cash,0.00,2.00",
  ].join("\n"), "later.csv");
  assert.equal(cli(["import", fresh], ledger).stdout, "Imported 1 entry.");
  assert.equal(load(ledger).nextId, 5);
  assert.equal(load(ledger).entries[1].id, 4);
});

test("import rejects a missing path and a missing file without creating a ledger", () => {
  const ledger = tempFile("ledger.json");
  assert.equal(cli(["import"], ledger).code, 2);
  const missing = cli(["import", tempFile("missing.csv")], ledger);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /file not found/);
  assert.equal(existsSync(ledger), false);
});

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { parseImportedEntries } from "../src/csv.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

const header = "id,date,description,account,debit,credit";

function csvFile(text: string, name = "entries.csv"): string {
  const file = tempFile(name);
  writeFileSync(file, text);
  return file;
}

test("import appends exported entries and assigns new ids", () => {
  const source = tempFile("source.json");
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], source);
  cli(["add", "2026-01-15", 'Say "hi", pal', "Assets:Cash, Main", "Income:Services", "1"], source);
  const exported = cli(["export"], source).stdout;
  const csv = csvFile(`${exported}\n`);
  const ledger = tempFile("ledger.json");
  cli(["add", "2026-03-01", "Existing", "Assets:Cash", "Equity:Opening", "5"], ledger);
  const imported = cli(["import", csv], ledger);
  assert.deepEqual(imported, { code: 0, stdout: "Imported 2 entries.", stderr: "" });
  const data = load(ledger);
  assert.equal(data.nextId, 4);
  assert.equal(data.entries[0].description, "Existing");
  assert.deepEqual(
    data.entries.slice(1).map((entry) => ({
      id: entry.id,
      date: entry.date,
      description: entry.description,
      postings: entry.postings,
    })),
    [
      {
        id: 2,
        date: "2026-01-15",
        description: 'Say "hi", pal',
        postings: [
          { account: "Assets:Cash, Main", debit: 100, credit: 0 },
          { account: "Income:Services", debit: 0, credit: 100 },
        ],
      },
      {
        id: 3,
        date: "2026-02-01",
        description: "Coffee",
        postings: [
          { account: "Expenses:Meals", debit: 375, credit: 0 },
          { account: "Assets:Cash", debit: 0, credit: 375 },
        ],
      },
    ],
  );
  assert.match(cli(["balance"], ledger).stdout, /Total\s+6\.00\s+6\.00$/);
});

test("import canonicalizes accounts and reports one entry", () => {
  const ledger = tempFile("ledger.json");
  const csv = csvFile([
    header,
    "9,2026-05-01, Drawer ,Assets: Cash,2.50,0.00",
    "9,2026-05-01,Drawer, 現金 ,0.00,2.50",
  ].join("\n"));
  assert.equal(cli(["import", csv], ledger).stdout, "Imported 1 entry.");
  assert.deepEqual(load(ledger).entries[0], {
    id: 1,
    date: "2026-05-01",
    description: "Drawer",
    postings: [
      { account: "Assets:Cash", debit: 250, credit: 0 },
      { account: "現金", debit: 0, credit: 250 },
    ],
  });
});

test("a header-only file imports nothing and does not create a ledger", () => {
  const csv = csvFile(`${header}\n`);
  const ledger = tempFile("ledger.json");
  assert.equal(cli(["import", csv], ledger).stdout, "Imported 0 entries.");
  assert.equal(existsSync(ledger), false);
  writeFileSync(csv, `\ufeff${header}\r\n`);
  assert.equal(cli(["import", csv], ledger).stdout, "Imported 0 entries.");
  assert.equal(existsSync(ledger), false);
});

test("a later invalid row reports its line and keeps the ledger unchanged", () => {
  const ledger = tempFile("ledger.json");
  cli(["add", "2026-01-01", "Open", "Assets:Cash", "Equity:Opening", "5"], ledger);
  const before = readFileSync(ledger, "utf8");
  const csv = csvFile([
    header,
    "1,2026-01-15,Rent,Expenses:Rent,10.00,0.00",
    "1,2026-01-15,Rent,Assets:Cash,0.00,9.00",
    "2,2026-02-31,Coffee,Expenses:Meals,1.00,0.00",
    "2,not-a-date,Coffee,Assets:Cash,0.00,1.00",
  ].join("\n"));
  const res = cli(["import", csv], ledger);
  assert.equal(res.code, 1);
  assert.equal(res.stdout, "");
  assert.equal(res.stderr, [
    `Error: ${csv}: line 3: Debits (10.00) must equal credits (9.00).`,
    `${csv}: line 4: Invalid date "2026-02-31". That calendar date does not exist.`,
    `${csv}: line 5: Invalid date "not-a-date". Use YYYY-MM-DD.`,
  ].join("\n"));
  assert.equal(readFileSync(ledger, "utf8"), before);
});

test("row errors name the line for ids, accounts, postings, and repeated ids", () => {
  const ledger = tempFile("ledger.json");
  const csv = csvFile([
    header,
    "01,2026-01-01,Rent,Expenses:Rent,1.00,0.00",
    "1,2026-01-01,Rent,Assets::Cash,0.00,1.00",
    "1,2026-01-02,Other,Assets:Cash,0.00,1.00",
    "2,2026-01-03,One,Expenses:Rent,1.00,1.00",
    "2,2026-01-03,One,Assets:Cash,0.00,0.00",
    "3,2026-01-04,Solo,Expenses:Rent,1.00,0.00",
    "4,2026-01-05,Later,Assets:Cash,2.00,0.00",
    "4,2026-01-05,Later,Equity:Opening,0.00,2.00",
    "2,2026-01-06,Again,Expenses:Rent,1.00,0.00",
  ].join("\n"));
  const res = cli(["import", csv], ledger);
  assert.equal(res.code, 1);
  assert.match(res.stderr, new RegExp(`${csv.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: line 2: Invalid id "01"`));
  assert.match(res.stderr, /line 3: Account must not have empty segments/);
  assert.match(res.stderr, /line 4: Date "2026-01-02" does not match 2026-01-01 from line 3/);
  assert.match(res.stderr, /line 4: Description does not match line 3/);
  assert.match(res.stderr, /line 5: A posting must be either a debit or a credit/);
  assert.match(res.stderr, /line 6: A posting must be either a debit or a credit/);
  assert.match(res.stderr, /line 7: An entry needs at least two postings/);
  assert.match(res.stderr, /line 10: id 2 already ended on line 6/);
  assert.equal(existsSync(ledger), false);
});

test("punctuation in a description or account segment is rejected before the ledger is created", () => {
  const ledger = tempFile("ledger.json");
  const csv = csvFile([
    header,
    "1,2026-01-01,---,Expenses:Rent,1.00,0.00",
    "1,2026-01-01,---,Assets:Cash,0.00,1.00",
    "2,2026-01-02,Rent,Expenses:---,1.00,0.00",
    "2,2026-01-02,Rent,Assets:Cash,0.00,1.00",
  ].join("\n"));
  const res = cli(["import", csv], ledger);
  assert.equal(res.code, 1);
  assert.match(res.stderr, /line 2: Description must contain a letter or digit/);
  assert.match(res.stderr, /line 4: Account must contain a letter or digit in each segment/);
  assert.equal(existsSync(ledger), false);
});

test("import rejects a bad header, a missing file, a directory, and a missing path", () => {
  const ledger = tempFile("ledger.json");
  writeFileSync(ledger, "{");
  const badHeader = csvFile("name,amount\nRent,1\n");
  const headerRes = cli(["import", badHeader], ledger);
  assert.equal(headerRes.code, 1);
  assert.match(headerRes.stderr, /line 1: header must be id,date,description,account,debit,credit/);
  assert.equal(readFileSync(ledger, "utf8"), "{");

  const missing = cli(["import", tempFile("missing.csv")], ledger);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /file not found/);

  const dir = tempFile("csv-dir");
  mkdirSync(dir);
  const directory = cli(["import", dir], ledger);
  assert.equal(directory.code, 1);
  assert.match(directory.stderr, /directory, not a CSV file/);

  assert.equal(cli(["import"], ledger).code, 2);
  assert.match(cli(["import", "a.csv", "b.csv"], ledger).stderr, /import requires a CSV or JSON file/);
  const valid = csvFile([
    header,
    "1,2026-01-01,Rent,Expenses:Rent,1.00,0.00",
    "1,2026-01-01,Rent,Assets:Cash,0.00,1.00",
  ].join("\n"));
  const corrupt = cli(["import", valid], ledger);
  assert.equal(corrupt.code, 1);
  assert.match(corrupt.stderr, /Could not parse/);
  assert.equal(readFileSync(ledger, "utf8"), "{");
});

test("parseImportedEntries keeps quoted commas and quotes from an export", () => {
  const csv = [
    header,
    '7,2026-04-02,"Say ""hi"", pal","Assets:Cash, Main",1.00,0.00',
    '7,2026-04-02,"Say ""hi"", pal",Income:Services,0.00,1.00',
  ].join("\n");
  assert.deepEqual(parseImportedEntries(csv, "quoted.csv"), [{
    date: "2026-04-02",
    description: 'Say "hi", pal',
    postings: [
      { account: "Assets:Cash, Main", debit: 100, credit: 0 },
      { account: "Income:Services", debit: 0, credit: 100 },
    ],
  }]);
});

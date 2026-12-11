import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { postingsToCsv } from "../src/csv.ts";
import type { Entry } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

function seed(file: string) {
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], file);
  cli(["add", "2026-01-01", "Opening balance", "Assets:Cash", "Equity:Opening", "5000"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
}

test("report shows one month of journal lines and gross account activity", () => {
  const file = tempFile();
  seed(file);
  const before = readFileSync(file, "utf8");
  const january = cli(["report", "2026-01"], file);
  assert.equal(january.code, 0);
  assert.match(january.stdout, /^Month 2026-01 \(3 entries\)\n/);
  assert.match(january.stdout, /Opening balance/);
  assert.match(january.stdout, /January rent/);
  assert.match(january.stdout, /Consulting/);
  assert.doesNotMatch(january.stdout, /Coffee|3\.75/);
  assert.match(january.stdout, /Account activity/);
  assert.match(january.stdout, /Assets:Cash\s+5500\.50\s+1200\.00/);
  assert.match(january.stdout, /Total\s+6700\.50\s+6700\.50$/);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.match(cli(["report", "--month", "2026-02"], file).stdout, /^Month 2026-02 \(1 entry\)\n/);
  assert.equal(cli(["report", "2026-03"], file).stdout, "No entries in 2026-03.");
  assert.equal(cli(["report"], file).stderr, "Error: report requires a month (YYYY-MM).");
  assert.match(cli(["report", "2026-13"], file).stderr, /Invalid month "2026-13"/);
});

test("a missing ledger reports an empty month without creating a file", () => {
  const file = tempFile();
  assert.equal(cli(["report", "2026-01"], file).stdout, "No entries in 2026-01.");
  assert.equal(existsSync(file), false);
});

test("export prints CSV in date order and quotes commas and quotes", () => {
  const entries: Entry[] = [
    {
      id: 2,
      date: "2026-02-01",
      description: 'Say "hi", pal',
      postings: [
        { account: "Assets:Cash, Main", debit: 100, credit: 0 },
        { account: "Income:Services", debit: 0, credit: 100 },
      ],
    },
    {
      id: 1,
      date: "2026-01-15",
      description: "January rent",
      postings: [
        { account: "Expenses:Rent", debit: 120000, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 120000 },
      ],
    },
  ];
  assert.equal(postingsToCsv(entries), [
    "id,date,description,account,debit,credit",
    "1,2026-01-15,January rent,Expenses:Rent,1200.00,0.00",
    "1,2026-01-15,January rent,Assets:Cash,0.00,1200.00",
    '2,2026-02-01,"Say ""hi"", pal","Assets:Cash, Main",1.00,0.00',
    '2,2026-02-01,"Say ""hi"", pal",Income:Services,0.00,1.00',
  ].join("\n"));
  assert.equal(postingsToCsv([]), "id,date,description,account,debit,credit");
});

test("export does not create a file and can filter by month", () => {
  const missing = tempFile();
  assert.equal(cli(["export"], missing).stdout, "id,date,description,account,debit,credit");
  assert.equal(existsSync(missing), false);
  const file = tempFile();
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  const before = readFileSync(file, "utf8");
  const csv = cli(["export"], file).stdout.split("\n");
  assert.equal(csv[1].startsWith("2,2026-01-15,"), true);
  assert.equal(csv[3].startsWith("1,2026-02-01,"), true);
  const january = cli(["export", "--month=2026-01"], file).stdout;
  assert.match(january, /January rent/);
  assert.doesNotMatch(january, /Coffee/);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(cli(["export", "extra"], file).code, 2);
});

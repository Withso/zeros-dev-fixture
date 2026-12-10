import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { formatReport } from "../src/format.ts";
import { load, type Entry } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

const JANUARY_REPORT = [
  "Month 2026-01 (3 entries)",
  "",
  "ID  Date        Description      Account            Debit   Credit",
  "--  ----------  ---------------  ---------------  -------  -------",
  "1   2026-01-01  Opening balance  Assets:Cash      5000.00",
  "1   2026-01-01  Opening balance  Equity:Opening            5000.00",
  "2   2026-01-15  January rent     Expenses:Rent    1200.00",
  "2   2026-01-15  January rent     Assets:Cash               1200.00",
  "3   2026-01-31  Consulting       Assets:Cash       500.50",
  "3   2026-01-31  Consulting       Income:Services            500.50",
  "",
  "Account activity",
  "Account            Debit   Credit",
  "---------------  -------  -------",
  "Assets:Cash      5500.50  1200.00",
  "Equity:Opening            5000.00",
  "Expenses:Rent    1200.00",
  "Income:Services            500.50",
  "---------------  -------  -------",
  "Total            6700.50  6700.50",
].join("\n");

const JANUARY_CSV = [
  "id,date,description,account,debit,credit",
  "1,2026-01-01,Opening balance,Assets:Cash,5000.00,0.00",
  "1,2026-01-01,Opening balance,Equity:Opening,0.00,5000.00",
  "2,2026-01-15,January rent,Expenses:Rent,1200.00,0.00",
  "2,2026-01-15,January rent,Assets:Cash,0.00,1200.00",
  "3,2026-01-31,Consulting,Assets:Cash,500.50,0.00",
  "3,2026-01-31,Consulting,Income:Services,0.00,500.50",
].join("\n");

function seed(file: string) {
  cli(["add", "2026-01-01", "Opening balance", "Assets:Cash", "Equity:Opening", "5000"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], file);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
}

test("report shows one month of journal lines and gross account activity", () => {
  const file = tempFile();
  seed(file);
  const before = readFileSync(file, "utf8");
  const january = cli(["report", "2026-01"], file);
  assert.equal(january.code, 0);
  assert.equal(january.stderr, "");
  assert.equal(january.stdout, JANUARY_REPORT);
  assert.equal(readFileSync(file, "utf8"), before);

  assert.match(cli(["report", "--month", "2026-02"], file).stdout, /^Month 2026-02 \(1 entry\)\n/);
  assert.match(cli(["report", "--month=2026-02"], file).stdout, /Coffee/);
  assert.match(cli(["report", "--month=2026-02"], file).stdout, /Expenses:Meals\s+3\.75/);
  assert.equal(cli(["report", "2026-03"], file).stdout, "No entries in 2026-03.");
  assert.equal(cli(["report"], file).stderr, "Error: report requires a month (YYYY-MM).");
  assert.equal(cli(["report", "2026-13"], file).stderr, 'Error: Invalid month "2026-13". Use YYYY-MM.');
  assert.equal(cli(["report", "2026-01", "2026-02"], file).stderr, "Error: report takes a single month (YYYY-MM).");
  assert.equal(cli(["report", "--month", "2026-01", "2026-02"], file).stderr, "Error: report takes a single month (YYYY-MM).");
  assert.match(cli(["report", "--month", "2026-01", "--month", "2026-02"], file).stderr, /only be given once/);
  assert.equal(cli(["report", "--day", "2026-01"], file).stderr, 'Error: Unexpected argument "--day".');
  assert.equal(readFileSync(file, "utf8"), before);
});

test("report sorts same-day entries by id and includes both month boundaries", () => {
  const file = tempFile();
  const entries: Entry[] = [
    {
      id: 2,
      date: "2026-01-01",
      description: "Later id",
      postings: [
        { account: "Assets:Cash", debit: 100, credit: 0 },
        { account: "Equity:Opening", debit: 0, credit: 100 },
      ],
    },
    {
      id: 1,
      date: "2026-01-31",
      description: "Earlier id",
      postings: [
        { account: "Expenses:Rent", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    },
    {
      id: 3,
      date: "2026-01-01",
      description: "After",
      postings: [
        { account: "Assets:Cash", debit: 50, credit: 0 },
        { account: "Equity:Opening", debit: 0, credit: 50 },
      ],
    },
  ];
  writeFileSync(file, JSON.stringify({ nextId: 4, entries }, null, 2) + "\n");
  const report = formatReport("2026-01", load(file).entries);
  const lines = report.split("\n").filter((line) => /^\d/.test(line));
  assert.deepEqual(lines.map((line) => line.trim().split(/\s+/)[0]), ["2", "2", "3", "3", "1", "1"]);
  assert.match(report, /2026-01-01/);
  assert.match(report, /2026-01-31/);
});

test("a missing ledger reports an empty month without creating a file", () => {
  const file = tempFile();
  assert.equal(cli(["report", "2026-01"], file).stdout, "No entries in 2026-01.");
  assert.equal(existsSync(file), false);
});

test("export prints CSV, can filter by month, and does not create a file", () => {
  const missing = tempFile();
  assert.deepEqual(cli(["export"], missing), {
    code: 0,
    stdout: "id,date,description,account,debit,credit",
    stderr: "",
  });
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  seed(file);
  const before = readFileSync(file, "utf8");
  assert.equal(cli(["export", "--month", "2026-01"], file).stdout, JANUARY_CSV);
  assert.equal(cli(["export", "--month=2026-01"], file).stdout, JANUARY_CSV);
  const full = cli(["export"], file).stdout;
  assert.match(full, /Coffee/);
  assert.ok(full.startsWith(`${JANUARY_CSV}\n`));
  assert.match(full, /4,2026-02-01,Coffee,Expenses:Meals,3\.75,0\.00/);
  assert.equal(cli(["export", "--month", "2026-05"], file).stdout, "id,date,description,account,debit,credit");
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(cli(["export", "extra"], file).code, 2);
  assert.equal(cli(["export", "--month"], file).stderr, "Error: --month requires YYYY-MM.");
  assert.match(cli(["export", "--month", "2026-01", "--month", "2026-02"], file).stderr, /only be given once/);
  assert.equal(cli(["export", "--month", "2026-13"], file).code, 2);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("export quotes commas and quotes and follows date order", () => {
  const file = tempFile();
  cli(["add", "2026-04-02", 'Say "hi", pal', "Assets:Cash, Main", "Income:Services", "1"], file);
  cli(["add", "2026-04-03", "Next", "Assets:Cash", "Income:Services", "2"], file);
  assert.equal(cli(["export"], file).stdout, [
    "id,date,description,account,debit,credit",
    '1,2026-04-02,"Say ""hi"", pal","Assets:Cash, Main",1.00,0.00',
    '1,2026-04-02,"Say ""hi"", pal",Income:Services,0.00,1.00',
    "2,2026-04-03,Next,Assets:Cash,2.00,0.00",
    "2,2026-04-03,Next,Income:Services,0.00,2.00",
  ].join("\n"));

  const reversed = tempFile();
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], reversed);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], reversed);
  assert.deepEqual(load(reversed).entries.map((entry) => entry.date), ["2026-02-01", "2026-01-15"]);
  const csv = cli(["export"], reversed).stdout.split("\n");
  assert.equal(csv[1].startsWith("2,2026-01-15,"), true);
  assert.equal(csv[3].startsWith("1,2026-02-01,"), true);
  const january = cli(["export", "--month=2026-01"], reversed).stdout;
  assert.match(january, /January rent/);
  assert.doesNotMatch(january, /Coffee/);
});

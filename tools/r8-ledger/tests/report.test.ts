import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { formatReport } from "../src/format.ts";
import { load, type Entry } from "../src/store.ts";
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
  assert.equal(january.stderr, "");
  assert.match(january.stdout, /^Month 2026-01 \(3 entries\)\n/);
  assert.match(january.stdout, /Opening balance/);
  assert.match(january.stdout, /January rent/);
  assert.match(january.stdout, /Consulting/);
  assert.doesNotMatch(january.stdout, /Coffee|3\.75/);
  assert.match(january.stdout, /Account activity/);
  assert.match(january.stdout, /Assets:Cash\s+5500\.50\s+1200\.00/);
  assert.match(january.stdout, /Total\s+6700\.50\s+6700\.50$/);
  const opening = january.stdout.split("\n").find((line) => line.includes("Opening balance") && line.includes("Assets:Cash"));
  const rent = january.stdout.split("\n").find((line) => line.includes("January rent"));
  assert.ok(opening && rent && january.stdout.indexOf(opening) < january.stdout.indexOf(rent));
  assert.equal(readFileSync(file, "utf8"), before);

  assert.match(cli(["report", "--month", "2026-02"], file).stdout, /^Month 2026-02 \(1 entry\)\n/);
  assert.match(cli(["report", "--month=2026-02"], file).stdout, /Coffee/);
  assert.equal(cli(["report", "2026-03"], file).stdout, "No entries in 2026-03.");
  assert.equal(cli(["report"], file).stderr, "Error: report requires a month (YYYY-MM).");
  assert.match(cli(["report", "2026-13"], file).stderr, /Invalid month "2026-13"/);
  assert.match(cli(["report", "2026-01", "2026-02"], file).stderr, /single month/);
  assert.match(cli(["report", "--month", "2026-01", "2026-02"], file).stderr, /single month/);
  assert.match(cli(["report", "--month", "2026-01", "--month", "2026-02"], file).stderr, /only be given once/);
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
  cli(["add", "2026-04-02", 'Say "hi", pal', "Assets:Cash, Main", "Income:Services", "1"], file);
  cli(["add", "2026-04-03", "Next", "Assets:Cash", "Income:Services", "2"], file);
  const before = readFileSync(file, "utf8");
  assert.equal(cli(["export"], file).stdout, [
    "id,date,description,account,debit,credit",
    '1,2026-04-02,"Say ""hi"", pal","Assets:Cash, Main",1.00,0.00',
    '1,2026-04-02,"Say ""hi"", pal",Income:Services,0.00,1.00',
    "2,2026-04-03,Next,Assets:Cash,2.00,0.00",
    "2,2026-04-03,Next,Income:Services,0.00,2.00",
  ].join("\n"));
  assert.equal(cli(["export", "--month", "2026-04"], file).stdout, cli(["export"], file).stdout);
  assert.equal(cli(["export", "--month", "2026-05"], file).stdout, "id,date,description,account,debit,credit");
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(cli(["export", "extra"], file).code, 2);
  assert.equal(cli(["export", "--month"], file).stderr, "Error: --month requires YYYY-MM.");
});

test("export follows date order even when the file was written later-first", () => {
  const file = tempFile();
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  const csv = cli(["export"], file).stdout.split("\n");
  assert.equal(csv[1].startsWith("2,2026-01-15,"), true);
  assert.equal(csv[3].startsWith("1,2026-02-01,"), true);
  const january = cli(["export", "--month=2026-01"], file).stdout;
  assert.match(january, /January rent/);
  assert.doesNotMatch(january, /Coffee/);
});

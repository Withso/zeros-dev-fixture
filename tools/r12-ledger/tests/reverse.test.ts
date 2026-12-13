import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

test("reverse swaps sides, keeps the original, and clears the trial balance", () => {
  const file = tempFile();
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  const reversed = cli(["reverse", "1"], file);
  assert.deepEqual(reversed, {
    code: 0,
    stdout: "Reversed #1 as #2: Reverse #1: January rent (2026-01-15, 1200.00)",
    stderr: "",
  });
  const data = load(file);
  assert.equal(data.nextId, 3);
  assert.deepEqual(data.entries[0].postings, [
    { account: "Expenses:Rent", debit: 120000, credit: 0 },
    { account: "Assets:Cash", debit: 0, credit: 120000 },
  ]);
  assert.deepEqual(data.entries[1], {
    id: 2,
    date: "2026-01-15",
    description: "Reverse #1: January rent",
    postings: [
      { account: "Expenses:Rent", debit: 0, credit: 120000 },
      { account: "Assets:Cash", debit: 120000, credit: 0 },
    ],
  });
  assert.equal(cli(["balance"], file).stdout, "No open balances.");
  assert.match(cli(["report", "2026-01"], file).stdout, /Month 2026-01 \(2 entries\)/);
});

test("reverse accepts a new date and description and keeps a split posting order", () => {
  const file = tempFile();
  cli([
    "add",
    "--date", "2026-03-02",
    "--desc", "Payroll",
    "--debit", "Expenses:Wages", "3000",
    "--credit", "Liabilities:Payable", "200",
    "--credit", "Assets:Cash", "2800",
  ], file);
  const reversed = cli([
    "reverse",
    "1",
    "--date=2026-03-05",
    "--description", "Void", "payroll",
  ], file);
  assert.equal(reversed.stdout, "Reversed #1 as #2: Void payroll (2026-03-05, 3000.00)");
  assert.deepEqual(load(file).entries[1].postings, [
    { account: "Expenses:Wages", debit: 0, credit: 300000 },
    { account: "Liabilities:Payable", debit: 20000, credit: 0 },
    { account: "Assets:Cash", debit: 280000, credit: 0 },
  ]);
  const report = cli(["report", "2026-03"], file).stdout;
  assert.ok(report.indexOf("Payroll") < report.indexOf("Void payroll"));
  assert.match(cli(["balance", "--as-of", "2026-03-02"], file).stdout, /Expenses:Wages\s+3000\.00/);
  assert.equal(cli(["balance"], file).stdout, "No open balances.");
});

test("a missing id or a bad argument leaves the ledger unchanged", () => {
  const missing = tempFile();
  const absent = cli(["reverse", "1"], missing);
  assert.equal(absent.code, 1);
  assert.equal(absent.stdout, "");
  assert.equal(absent.stderr, "Error: No entry #1.");
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  const before = readFileSync(file, "utf8");
  const unknown = cli(["reverse", "9"], file);
  assert.equal(unknown.code, 1);
  assert.equal(unknown.stderr, "Error: No entry #9.");
  assert.equal(readFileSync(file, "utf8"), before);

  const corrupt = tempFile();
  writeFileSync(corrupt, "{");
  for (const args of [
    ["reverse"],
    ["reverse", "0"],
    ["reverse", "01"],
    ["reverse", "1", "2"],
    ["reverse", "1", "--date", "2026-02-31"],
    ["reverse", "1", "--date"],
    ["reverse", "1", "--desc"],
    ["reverse", "--bogus", "1"],
    ["reverse", "1", "--desc", "One", "--description", "Two"],
  ]) {
    const res = cli(args, corrupt);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /^Error: /);
    assert.equal(readFileSync(corrupt, "utf8"), "{");
  }
  assert.equal(cli(["reverse", "1"], corrupt).code, 1);
  assert.match(cli(["reverse", "1"], corrupt).stderr, /Could not parse/);
  assert.equal(readFileSync(corrupt, "utf8"), "{");
});

test("a default description that is too long is refused until --desc is given", () => {
  const file = tempFile();
  const description = "d".repeat(200);
  cli(["add", "2026-01-01", description, "A", "B", "1"], file);
  const before = readFileSync(file, "utf8");
  const rejected = cli(["reverse", "1"], file);
  assert.equal(rejected.code, 2);
  assert.match(rejected.stderr, /Description must be at most 200 characters/);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(cli(["reverse", "1", "--desc", "Void"], file).stdout, "Reversed #1 as #2: Void (2026-01-01, 1.00)");
  assert.equal(load(file).entries[0].description, description);
});

test("reverse uses a stored nextId and can reverse the same entry twice", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 10,
    entries: [{
      id: 4,
      date: "2026-01-01",
      description: "Open",
      postings: [
        { account: "Assets:Cash", debit: 500, credit: 0 },
        { account: "Equity:Opening", debit: 0, credit: 500 },
      ],
    }],
  }));
  assert.equal(cli(["reverse", "4"], file).stdout, "Reversed #4 as #10: Reverse #4: Open (2026-01-01, 5.00)");
  assert.equal(cli(["reverse", "4"], file).stdout, "Reversed #4 as #11: Reverse #4: Open (2026-01-01, 5.00)");
  const data = load(file);
  assert.equal(data.nextId, 12);
  assert.deepEqual(data.entries.map((entry) => entry.id), [4, 10, 11]);
  assert.match(cli(["balance"], file).stdout, /Equity:Opening\s+5\.00/);
  assert.match(cli(["balance"], file).stdout, /Assets:Cash\s+5\.00\n/);
});

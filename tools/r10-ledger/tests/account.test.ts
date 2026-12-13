import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

const JANUARY_CASH = [
  "Assets:Cash (3 postings)",
  "",
  "Date        ID  Description        Debit   Credit     Balance",
  "----------  --  ---------------  -------  -------  ----------",
  "2026-01-01  1   Opening balance  5000.00           5000.00 DR",
  "2026-01-15  2   January rent              1200.00  3800.00 DR",
  "2026-01-31  3   Consulting        500.50           4300.50 DR",
  "----------  --  ---------------  -------  -------  ----------",
  "Total                            5500.50  1200.00  4300.50 DR",
].join("\n");

function seed(file: string) {
  cli(["add", "2026-01-01", "Opening balance", "Assets:Cash", "Equity:Opening", "5000"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], file);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
}

test("account lists postings in date order with a running debit balance", () => {
  const file = tempFile();
  seed(file);
  const before = readFileSync(file, "utf8");
  const january = cli(["account", "Assets: Cash", "--from", "2026-01-01", "--to=2026-01-31"], file);
  assert.equal(january.code, 0);
  assert.equal(january.stderr, "");
  assert.equal(january.stdout, JANUARY_CASH);
  assert.equal(readFileSync(file, "utf8"), before);

  const full = cli(["account", "Assets:Cash"], file).stdout;
  assert.match(full, /^Assets:Cash \(4 postings\)\n/);
  assert.match(full, /Coffee\s+3\.75\s+4296\.75 DR\n/);
  assert.match(cli(["account", "Equity:Opening"], file).stdout, /5000\.00 CR$/);
  assert.equal(cli(["account", "assets:cash"], file).stdout, "No postings for assets:cash.");
});

test("account ranges are inclusive and name the empty window", () => {
  const file = tempFile();
  seed(file);
  assert.match(cli(["account", "Assets:Cash", "--from", "2026-01-15", "--to", "2026-01-15"], file).stdout, /^Assets:Cash \(1 posting\)\n/);
  assert.match(cli(["account", "Assets:Cash", "--from", "2026-01-15"], file).stdout, /January rent/);
  assert.match(cli(["account", "Assets:Cash", "--from", "2026-01-15"], file).stdout, /Coffee/);
  assert.doesNotMatch(cli(["account", "Assets:Cash", "--to", "2026-01-15"], file).stdout, /Consulting|Coffee/);
  assert.equal(
    cli(["account", "Assets:Cash", "--from", "2026-03-01"], file).stdout,
    "No postings for Assets:Cash from 2026-03-01.",
  );
  assert.equal(
    cli(["account", "Assets:Cash", "--to", "2025-12-31"], file).stdout,
    "No postings for Assets:Cash to 2025-12-31.",
  );
  assert.equal(
    cli(["account", "Expenses:Meals", "--from", "2026-01-01", "--to", "2026-01-31"], file).stdout,
    "No postings for Expenses:Meals from 2026-01-01 to 2026-01-31.",
  );
});

test("repeated postings to one account update the running balance in posting order", () => {
  const file = tempFile();
  cli([
    "add",
    "--date", "2026-04-01",
    "--desc", "Split cash",
    "--credit", "Assets:Cash", "2",
    "--debit", "Assets:Cash", "10",
    "--credit", "Equity:Opening", "8",
  ], file);
  const statement = cli(["account", "Assets:Cash"], file).stdout;
  const lines = statement.split("\n").filter((line) => line.startsWith("2026-04-01"));
  assert.equal(lines.length, 2);
  assert.match(lines[0], /2\.00\s+2\.00 CR$/);
  assert.match(lines[1], /10\.00\s+8\.00 DR$/);
  assert.match(statement, /Total\s+10\.00\s+2\.00\s+8\.00 DR$/);
});

test("a missing ledger and rejected arguments do not create or change a file", () => {
  const missing = tempFile();
  assert.equal(cli(["account", "Assets:Cash"], missing).stdout, "No postings for Assets:Cash.");
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  writeFileSync(file, "{");
  for (const args of [
    ["account"],
    ["account", "Assets:Cash", "extra"],
    ["account", "***"],
    ["account", "Assets:Cash", "--from", "2026-02-31"],
    ["account", "Assets:Cash", "--from", "2026-02-02", "--to", "2026-02-01"],
    ["account", "Assets:Cash", "--from"],
    ["account", "Assets:Cash", "--to"],
    ["account", "--month", "2026-01"],
  ]) {
    const res = cli(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /^Error: /);
    assert.equal(readFileSync(file, "utf8"), "{");
  }
  assert.equal(cli(["account", "Assets:Cash"], file).code, 1);
  assert.match(cli(["account", "Assets:Cash"], file).stderr, /Could not parse/);
  assert.equal(readFileSync(file, "utf8"), "{");
  assert.equal(load(tempFile()).entries.length, 0);
});

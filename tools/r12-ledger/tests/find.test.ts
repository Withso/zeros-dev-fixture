import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { cli, tempFile } from "./helpers.ts";

function journalIds(stdout: string): string[] {
  return stdout.split("\n").filter((line) => /^\d+\s+\d{4}-/.test(line)).map((line) => line.trim().split(/\s+/)[0]);
}

function seed(file: string) {
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], file);
}

test("find matches a description substring and orders by date then id", () => {
  const file = tempFile();
  seed(file);
  const before = readFileSync(file, "utf8");
  const found = cli(["find", "January", "rent"], file);
  assert.equal(found.code, 0);
  assert.equal(found.stderr, "");
  assert.match(found.stdout, /^1 matching entry\n/);
  assert.match(found.stdout, /January rent/);
  assert.match(found.stdout, /Expenses:Rent\s+1200\.00/);
  assert.match(found.stdout, /Assets:Cash\s+1200\.00/);
  assert.doesNotMatch(found.stdout, /Coffee|Consulting/);
  assert.deepEqual(journalIds(found.stdout), ["2", "2"]);
  assert.equal(readFileSync(file, "utf8"), before);

  const both = cli(["find", "n"], file).stdout;
  assert.match(both, /^2 matching entries\n/);
  assert.deepEqual(journalIds(both), ["2", "2", "3", "3"]);
});

test("find can limit the month and show one account's lines", () => {
  const file = tempFile();
  seed(file);
  const cash = cli(["find", "rent", "--account", "Assets: Cash", "--month", "2026-01"], file);
  assert.match(cash.stdout, /^1 matching entry\n/);
  assert.match(cash.stdout, /Assets:Cash\s+1200\.00/);
  assert.doesNotMatch(cash.stdout, /Expenses:Rent/);
  assert.equal(cli(["find", "rent", "--month=2026-02"], file).stdout, "No matching entries.");
  assert.equal(cli(["find", "Rent"], file).stdout, "No matching entries.");
  assert.equal(cli(["find", "rent", "--account", "Expenses:Meals"], file).stdout, "No matching entries.");
});

test("find on a missing ledger does not create a file", () => {
  const file = tempFile();
  assert.equal(cli(["find", "rent"], file).stdout, "No matching entries.");
  assert.equal(existsSync(file), false);
});

test("rejected find arguments leave a corrupt ledger untouched", () => {
  const file = tempFile();
  writeFileSync(file, "{");
  for (const args of [
    ["find"],
    ["find", "   "],
    ["find", "bad\ntext"],
    ["find", "x".repeat(201)],
    ["find", "rent", "extra", "--month", "2026-13"],
    ["find", "--month", "2026-13", "rent"],
    ["find", "rent", "--month", "2026-01", "--month", "2026-02"],
    ["find", "rent", "--account"],
    ["find", "rent", "--account", "***"],
    ["find", "rent", "--day", "2026-01"],
  ]) {
    const res = cli(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /^Error: /);
    assert.equal(readFileSync(file, "utf8"), "{");
  }
  assert.equal(cli(["find", "rent"], file).code, 1);
  assert.match(cli(["find", "rent"], file).stderr, /Could not parse/);
  assert.equal(readFileSync(file, "utf8"), "{");
});

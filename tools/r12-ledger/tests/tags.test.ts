import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

test("add stores tags and tags lists them", () => {
  const file = tempFile("ledger.json");
  const added = cli([
    "add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "40",
    "--tag", "client, rent",
  ], file);
  assert.equal(added.stdout, "Added #1: January rent (2026-01-15, 40.00) [client, rent]");
  assert.deepEqual(load(file).entries[0].tags, ["client", "rent"]);
  cli(["add", "2026-01-20", "Coffee", "Expenses:Meals", "Assets:Cash", "3", "--tag", "rent"], file);
  cli(["add", "2026-01-21", "Opening", "Assets:Cash", "Equity:Opening", "100"], file);
  const listed = cli(["tags"], file);
  assert.equal(listed.code, 0, listed.stderr);
  assert.match(listed.stdout, /client\s+1/);
  assert.match(listed.stdout, /rent\s+2/);
  assert.doesNotMatch(listed.stdout, /Opening/);
  const missing = tempFile("missing.json");
  assert.equal(cli(["tags"], missing).stdout, "No tags.");
  assert.equal(existsSync(missing), false);
  const dup = tempFile("dup.json");
  const rejected = cli(["add", "2026-01-22", "Fee", "Expenses:Fees", "Assets:Cash", "1", "--tag", "rent", "--tag", "rent"], dup);
  assert.equal(rejected.code, 2);
  assert.match(rejected.stderr, /Tag "rent" is repeated/);
  assert.equal(existsSync(dup), false);
});

test("balance, report, and stats keep entries that have every tag", () => {
  const file = tempFile("ledger.json");
  cli(["add", "2026-01-01", "Opening", "Assets:Cash", "Equity:Opening", "100"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "40", "--tag", "rent", "--tag", "client"], file);
  cli(["add", "2026-01-20", "Coffee", "Expenses:Meals", "Assets:Cash", "3", "--tag=rent"], file);
  cli(["add", "2026-02-02", "Later", "Expenses:Rent", "Assets:Cash", "5", "--tag", "rent"], file);
  const balance = cli(["balance", "--tag", "rent"], file);
  assert.match(balance.stdout, /^Tagged rent\n/);
  assert.match(balance.stdout, /Expenses:Rent\s+45\.00/);
  assert.match(balance.stdout, /Expenses:Meals\s+3\.00/);
  assert.doesNotMatch(balance.stdout, /Equity:Opening/);
  const both = cli(["balance", "--tag", "rent", "--tag", "client"], file).stdout;
  assert.match(both, /Tagged rent and client/);
  assert.match(both, /Expenses:Rent\s+40\.00/);
  assert.doesNotMatch(both, /Meals|Equity/);
  assert.equal(
    cli(["balance", "--tag", "missing"], file).stdout,
    "No entries tagged missing.",
  );
  const report = cli(["report", "2026-01", "--tag", "rent"], file);
  assert.match(report.stdout, /^Month 2026-01 \(2 entries, tagged rent\)/);
  assert.match(report.stdout, /January rent/);
  assert.match(report.stdout, /Coffee/);
  assert.doesNotMatch(report.stdout, /Opening|Later/);
  assert.equal(cli(["report", "--tag", "client", "2026-02"], file).stdout, "No entries tagged client in 2026-02.");
  const stats = cli(["stats", "--tag", "rent", "--to", "2026-01-31", "--json"], file);
  const parsed = JSON.parse(stats.stdout) as { tags: string[]; accounts: Array<{ account: string }> };
  assert.deepEqual(parsed.tags, ["rent"]);
  assert.deepEqual(parsed.accounts.map((row) => row.account), ["Assets:Cash", "Expenses:Meals", "Expenses:Rent"]);
  assert.equal(cli(["stats", "--from", "2026-03-01", "--tag", "rent"], file).stdout, "No entries tagged rent on or after 2026-03-01.");
});

test("a tagged balance ignores carried balances from other entries", () => {
  const file = tempFile("ledger.json");
  cli(["add", "2026-01-01", "Opening", "Assets:Cash", "Equity:Opening", "100"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "40", "--tag", "rent"], file);
  cli(["close-period", "2026-01"], file);
  const filtered = cli(["balance", "--tag", "rent"], file).stdout;
  assert.match(filtered, /Expenses:Rent\s+40\.00/);
  assert.doesNotMatch(filtered, /Equity:Opening/);
  assert.match(cli(["balance"], file).stdout, /Equity:Opening\s+100\.00/);
});

test("tags are case-sensitive and a broken tag list is rejected", () => {
  const file = tempFile("ledger.json");
  cli(["add", "2026-04-01", "Rent", "Expenses:Rent", "Assets:Cash", "10", "--tag", "Rent"], file);
  assert.equal(cli(["balance", "--tag", "rent"], file).stdout, "No entries tagged rent.");
  assert.match(cli(["balance", "--tag", "Rent"], file).stdout, /Expenses:Rent\s+10\.00/);
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      id: 1,
      date: "2026-04-01",
      description: "Rent",
      tags: ["rent", "rent"],
      postings: [
        { account: "Expenses:Rent", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.throws(() => load(file), /duplicate tag rent/);
  const blank = tempFile("blank.json");
  writeFileSync(blank, JSON.stringify({
    nextId: 2,
    entries: [{
      id: 1,
      date: "2026-04-01",
      description: "Rent",
      tags: [],
      postings: [
        { account: "Expenses:Rent", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.equal(load(blank).entries[0].tags, undefined);
  assert.equal(readFileSync(blank, "utf8").includes("\"tags\""), true);
});

test("help lists tags", () => {
  assert.match(USAGE, /--tag <tag>/);
  assert.match(USAGE, /\n  tags\n/);
});

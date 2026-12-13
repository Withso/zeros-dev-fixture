import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { cli, tempFile } from "./helpers.ts";

test("a clean ledger and a matching closed period have no issues", () => {
  const file = tempFile("ledger.json");
  cli(["add", "2026-01-01", "Opening", "Assets:Cash", "Equity:Opening", "100"], file);
  cli(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "40"], file);
  cli(["close-period", "2026-01"], file);
  const audited = cli(["audit"], file);
  assert.equal(audited.code, 0, audited.stderr);
  assert.equal(audited.stdout, "No issues.");
  assert.equal(readFileSync(file, "utf8").includes("\"entries\""), true);
  const missing = tempFile("missing.json");
  const empty = cli(["audit", "--json"], missing);
  assert.equal(empty.code, 0);
  assert.deepEqual(JSON.parse(empty.stdout), { issues: [] });
  assert.equal(existsSync(missing), false);
});

test("audit reports unbalanced entries, duplicate ids, and unknown accounts", () => {
  const file = tempFile("ledger.json");
  writeFileSync(file, JSON.stringify({
    nextId: 3,
    entries: [
      {
        id: 1,
        date: "2026-03-01",
        description: "Rent",
        postings: [
          { account: "???", debit: 1000, credit: 0 },
          { account: "Assets:Cash", debit: 0, credit: 900 },
        ],
      },
      {
        id: 1,
        date: "2026-03-02",
        description: "Copy",
        postings: [
          { account: "Expenses:Fees", debit: 100, credit: 0 },
          { account: "Assets:Cash", debit: 0, credit: 100 },
        ],
      },
    ],
  }));
  const before = readFileSync(file, "utf8");
  const audited = cli(["audit", "--json"], file);
  assert.equal(audited.code, 1);
  assert.equal(audited.stderr, "");
  assert.deepEqual(JSON.parse(audited.stdout), {
    issues: [
      {
        code: "unknown-account",
        id: 1,
        account: "???",
        message: "Entry #1 posting 1 has unknown account \"???\".",
      },
      {
        code: "unbalanced",
        id: 1,
        message: "Entry #1 debits (10.00) must equal credits (9.00).",
      },
      {
        code: "duplicate-id",
        id: 1,
        message: "Duplicate entry id 1.",
      },
    ],
  });
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(cli(["audit", "--json", "--json"], file).code, 2);
});

test("a closed period that no longer matches its entries lists those dates", () => {
  const file = tempFile("ledger.json");
  cli(["add", "2026-01-01", "Opening", "Assets:Cash", "Equity:Opening", "100"], file);
  cli(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "40"], file);
  cli(["close-period", "2026-01"], file);
  const data = JSON.parse(readFileSync(file, "utf8")) as { entries: unknown[] };
  data.entries.push({
    id: 3,
    date: "2026-01-20",
    description: "Late",
    postings: [
      { account: "Expenses:Fees", debit: 500, credit: 0 },
      { account: "Assets:Cash", debit: 0, credit: 500 },
    ],
  });
  writeFileSync(file, JSON.stringify(data));
  const audited = cli(["audit"], file);
  assert.equal(audited.code, 1);
  assert.match(audited.stdout, /Entry #1 date 2026-01-01 is in closed period 2026-01/);
  assert.match(audited.stdout, /Entry #2 date 2026-01-15 is in closed period 2026-01/);
  assert.match(audited.stdout, /Entry #3 date 2026-01-20 is in closed period 2026-01/);
});

test("an account that is only in a closed snapshot is unknown", () => {
  const file = tempFile("ledger.json");
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      id: 1,
      date: "2026-01-01",
      description: "Opening",
      postings: [
        { account: "Assets:Cash", debit: 10000, credit: 0 },
        { account: "Equity:Opening", debit: 0, credit: 10000 },
      ],
    }],
    closedPeriods: [{
      month: "2026-01",
      balances: [
        { account: "Assets:Cash", debit: 10000, credit: 0 },
        { account: "Equity:Opening", debit: 0, credit: 10000 },
        { account: "Assets:Ghost", debit: 0, credit: 0 },
      ],
    }],
  }));
  const audited = cli(["audit"], file);
  assert.equal(audited.code, 1);
  assert.equal(audited.stdout, 'Unknown account "Assets:Ghost" in closed period 2026-01.');
});

test("help lists audit", () => {
  assert.match(USAGE, /audit \[--json\]/);
});

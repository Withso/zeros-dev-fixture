import assert from "node:assert/strict";
import { test } from "node:test";
import { UsageError } from "../src/errors.ts";
import { accountActivity, entriesInMonth, trialBalance } from "../src/ledger.ts";
import { buildPostings } from "../src/validate/index.ts";
import type { Entry } from "../src/store.ts";

function entry(id: number, date: string, postings: Entry["postings"], description = "Item"): Entry {
  return { id, date, description, postings };
}

const rent = entry(1, "2026-01-15", [
  { account: "Expenses:Rent", debit: 120000, credit: 0 },
  { account: "Assets:Cash", debit: 0, credit: 120000 },
]);
const consulting = entry(2, "2026-01-31", [
  { account: "Assets:Cash", debit: 50050, credit: 0 },
  { account: "Income:Services", debit: 0, credit: 50050 },
]);
const coffee = entry(3, "2026-02-01", [
  { account: "Expenses:Meals", debit: 375, credit: 0 },
  { account: "Assets:Cash", debit: 0, credit: 375 },
]);

test("buildPostings balances cents and preserves posting order", () => {
  assert.deepEqual(
    buildPostings([
      { side: "credit", account: " Assets:Cash ", amount: "0.30" },
      { side: "debit", account: "Expenses:Supplies", amount: "0.10" },
      { side: "debit", account: "Expenses:Supplies", amount: "0.20" },
    ]),
    [
      { account: "Assets:Cash", debit: 0, credit: 30 },
      { account: "Expenses:Supplies", debit: 10, credit: 0 },
      { account: "Expenses:Supplies", debit: 20, credit: 0 },
    ],
  );
});

test("buildPostings rejects an unbalanced entry and fewer than two postings", () => {
  assert.throws(
    () => buildPostings([
      { side: "debit", account: "A", amount: "0.10" },
      { side: "debit", account: "A", amount: "0.20" },
      { side: "credit", account: "B", amount: "0.31" },
    ]),
    (error: unknown) => {
      assert.ok(error instanceof UsageError);
      assert.equal((error as Error).message, "Debits (0.30) must equal credits (0.31).");
      return true;
    },
  );
  assert.throws(
    () => buildPostings([{ side: "debit", account: "A", amount: "1" }]),
    /at least two postings/,
  );
});

test("trial balance nets accounts and sorts names by UTF-16 code units", () => {
  const trial = trialBalance([
    entry(1, "2026-01-01", [
      { account: "cash", debit: 500, credit: 0 },
      { account: "Equity", debit: 0, credit: 500 },
    ]),
    entry(2, "2026-01-02", [
      { account: "Cash", debit: 1000, credit: 0 },
      { account: "Equity", debit: 0, credit: 1000 },
    ]),
    entry(3, "2026-01-03", [
      { account: "Cash", debit: 0, credit: 400 },
      { account: "Expenses", debit: 400, credit: 0 },
    ]),
  ]);
  assert.deepEqual(trial.rows, [
    { account: "Cash", debit: 600, credit: 0 },
    { account: "Equity", debit: 0, credit: 1500 },
    { account: "Expenses", debit: 400, credit: 0 },
    { account: "cash", debit: 500, credit: 0 },
  ]);
  assert.equal(trial.totalDebit, 1500);
  assert.equal(trial.totalCredit, 1500);
  assert.equal(trial.considered, 3);
});

test("trial balance omits zero nets and excludes entries after --as-of", () => {
  const wash = entry(1, "2026-01-01", [
    { account: "Assets:Cash", debit: 100, credit: 0 },
    { account: "Assets:Cash", debit: 0, credit: 100 },
  ]);
  assert.deepEqual(trialBalance([wash]).rows, []);
  assert.equal(trialBalance([wash]).considered, 1);

  const trial = trialBalance([rent, consulting, coffee], "2026-01-31");
  assert.equal(trial.considered, 2);
  assert.deepEqual(
    trial.rows.map((row) => [row.account, row.debit, row.credit]),
    [
      ["Assets:Cash", 0, 69950],
      ["Expenses:Rent", 120000, 0],
      ["Income:Services", 0, 50050],
    ],
  );
  assert.equal(trialBalance([rent], "2026-01-15").considered, 1);
  assert.equal(trialBalance([rent], "2026-01-14").considered, 0);
});

test("an unbalanced set of postings cannot produce a trial balance", () => {
  assert.throws(
    () => trialBalance([
      entry(1, "2026-01-01", [
        { account: "A", debit: 10, credit: 0 },
        { account: "B", debit: 0, credit: 9 },
      ]),
    ]),
    /Trial balance does not balance/,
  );
});

test("month selection sorts by date then id and leaves the original list alone", () => {
  const sameDay = [
    entry(2, "2026-01-15", rent.postings, "second"),
    entry(1, "2026-01-15", rent.postings, "first"),
  ];
  const original = [coffee, rent, sameDay[0]];
  const snapshot = structuredClone(original);
  assert.deepEqual(entriesInMonth(original, "2026-01").map((item) => item.id), [1, 2]);
  assert.deepEqual(entriesInMonth(sameDay, "2026-01").map((item) => [item.id, item.description]), [
    [1, "first"],
    [2, "second"],
  ]);
  assert.deepEqual(
    entriesInMonth([coffee, entry(4, "2026-01-01", rent.postings), entry(5, "2026-01-31", rent.postings), entry(6, "2025-12-31", rent.postings)], "2026-01").map((item) => item.id),
    [4, 5],
  );
  assert.deepEqual(entriesInMonth([coffee], "2026-03"), []);
  assert.deepEqual(original, snapshot);
});

test("account activity keeps gross debits and credits", () => {
  const rows = accountActivity([
    entry(1, "2026-01-01", [
      { account: "Assets:Cash", debit: 1000, credit: 0 },
      { account: "Equity", debit: 0, credit: 1000 },
    ]),
    entry(2, "2026-01-02", [
      { account: "Equity", debit: 1000, credit: 0 },
      { account: "Assets:Cash", debit: 0, credit: 1000 },
    ]),
  ]);
  assert.deepEqual(rows, [
    { account: "Assets:Cash", debit: 1000, credit: 1000 },
    { account: "Equity", debit: 1000, credit: 1000 },
  ]);
});

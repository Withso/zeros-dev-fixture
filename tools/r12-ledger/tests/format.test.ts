import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBalance, renderTable } from "../src/format.ts";
import { trialBalance } from "../src/ledger.ts";
import type { Entry } from "../src/store.ts";

test("renderTable right-aligns money and drops trailing padding", () => {
  assert.equal(renderTable(["A", "B"], [["x", "1"]], ["left", "right"]), ["A  B", "-  -", "x  1"].join("\n"));
  assert.equal(
    renderTable(["Amt"], [["1"], ["20"]], ["right"], ["20"]),
    ["Amt", "---", "  1", " 20", "---", " 20"].join("\n"),
  );
  assert.equal(
    renderTable(["Name", "Amt"], [["ab", ""], ["a", "1"]], ["left", "right"]),
    ["Name  Amt", "----  ---", "ab", "a" + " ".repeat(7) + "1"].join("\n"),
  );
});

test("formatBalance places net debits and credits in a trial balance", () => {
  const entries: Entry[] = [{
    id: 1,
    date: "2026-01-15",
    description: "January rent",
    postings: [
      { account: "Expenses:Rent", debit: 120000, credit: 0 },
      { account: "Assets:Cash", debit: 0, credit: 120000 },
    ],
  }];
  const expected = [
    "Account" + " ".repeat(10) + "Debit" + " ".repeat(3) + "Credit",
    "-".repeat(13) + "  " + "-".repeat(7) + "  " + "-".repeat(7),
    "Assets:Cash" + " ".repeat(13) + "1200.00",
    "Expenses:Rent  1200.00",
    "-".repeat(13) + "  " + "-".repeat(7) + "  " + "-".repeat(7),
    "Total" + " ".repeat(10) + "1200.00" + " ".repeat(2) + "1200.00",
  ].join("\n");
  assert.equal(formatBalance(trialBalance(entries), "No entries."), expected);
  assert.equal(formatBalance(trialBalance([]), "No entries."), "No entries.");
  assert.equal(
    formatBalance(trialBalance([{
      id: 1,
      date: "2026-01-01",
      description: "Wash",
      postings: [
        { account: "Assets:Cash", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }]), "No entries."),
    "No open balances.",
  );
});

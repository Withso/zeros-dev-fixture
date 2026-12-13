import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { parseDate, parseMonth } from "../src/dates.ts";
import { buildPostings } from "../src/ledger.ts";
import { assertPostingCount } from "../src/limits.ts";
import { parseStorePath } from "../src/paths.ts";
import { load } from "../src/store.ts";
import { parseAccount, parseDescription } from "../src/text.ts";
import { cli, tempFile } from "./helpers.ts";

const entry = {
  id: 1,
  date: "2026-01-15",
  description: "Check",
  postings: [
    { account: "Expenses:Rent", debit: 100, credit: 0 },
    { account: "Assets:Cash", debit: 0, credit: 100 },
  ],
};

test("an account must contain a letter or digit in each segment", () => {
  for (const name of ["---", "...", ",,,", "Expenses:---", "1000:!!!"]) {
    assert.throws(() => parseAccount(name), /letter or digit in each segment/);
  }
  assert.equal(parseAccount("1000:現金"), "1000:現金");
});

test("colon segments cannot be empty", () => {
  for (const name of ["Assets::Cash", ":Cash", "Cash:", "Assets: :", "Assets::", " : : "]) {
    assert.throws(() => parseAccount(name), /Account must not have empty segments/);
  }
});

test("spaces around colons are removed and spaces inside a segment stay", () => {
  assert.equal(parseAccount("  Assets: Cash  "), "Assets:Cash");
  assert.equal(parseAccount("Expenses: Rent"), "Expenses:Rent");
  assert.equal(parseAccount(" Assets : Cash Main "), "Assets:Cash Main");
});

test("digit-only and unicode accounts are accepted", () => {
  assert.equal(parseAccount("  1000  "), "1000");
  assert.equal(parseAccount("現金:小口"), "現金:小口");
  assert.equal(parseAccount("東京"), "東京");
});

test("a description must contain a letter or digit", () => {
  for (const raw of ["---", "...", "???", "--- ---"]) {
    assert.throws(() => parseDescription(raw), /Description must contain a letter or digit/);
  }
  assert.equal(parseDescription("  Rent 1  "), "Rent 1");
  assert.equal(parseDescription("100"), "100");
  assert.throws(() => parseDescription("ren\tt"), /Description cannot contain control characters/);
});

test("add stores a canonical account and rejects a punctuation description", () => {
  const file = tempFile();
  assert.equal(cli(["add", "2026-01-15", "Rent", "Assets: Cash", "Equity: Opening", "10"], file).code, 0);
  assert.deepEqual(load(file).entries[0].postings.map((posting) => posting.account), [
    "Assets:Cash",
    "Equity:Opening",
  ]);
  const before = readFileSync(file, "utf8");
  const rejected = cli(["add", "2026-01-16", "---", "Assets:Cash", "Equity:Opening", "1"], file);
  assert.equal(rejected.code, 2);
  assert.equal(rejected.stdout, "");
  assert.equal(rejected.stderr, "Error: Description must contain a letter or digit.");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("the flag form canonicalizes every account segment", () => {
  const file = tempFile();
  const added = cli([
    "add",
    "--date", "2026-08-01",
    "--desc", "Drawer 100",
    "--debit", " Assets : Cash ", "2.50",
    "--credit", " 現金 ", "2.50",
  ], file);
  assert.equal(added.code, 0, added.stderr);
  assert.deepEqual(load(file).entries[0].postings.map((posting) => posting.account), ["Assets:Cash", "現金"]);
  assert.equal(load(file).entries[0].description, "Drawer 100");
});

test("a punctuation account segment does not change an existing ledger", () => {
  const file = tempFile();
  cli(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  const before = readFileSync(file, "utf8");
  const res = cli(["add", "2026-01-16", "Bad", "Expenses:---", "Equity:Opening", "1"], file);
  assert.equal(res.code, 2);
  assert.equal(res.stderr, "Error: Account must contain a letter or digit in each segment.");
  assert.equal(readFileSync(file, "utf8"), before);
  const flagged = cli([
    "add", "--date", "2026-01-17", "--desc", "???",
    "--debit", "Assets:Cash", "1", "--credit", "Equity:Opening", "1",
  ], file);
  assert.equal(flagged.code, 2);
  assert.match(flagged.stderr, /Description must contain a letter or digit/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("load rejects a stored account segment without a letter or digit", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      ...entry,
      postings: [
        { account: "Expenses:---", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.throws(() => load(file), /letter or digit in each segment/);
  assert.throws(() => buildPostings([
    { side: "debit", account: "1000:!!!", amount: "1" },
    { side: "credit", account: "Assets:Cash", amount: "1" },
  ]), /letter or digit in each segment/);
});

test("load rejects a stored description that is only punctuation", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{ ...entry, description: "---" }],
  }));
  assert.throws(() => load(file), /description must contain a letter or digit/);
});

test("load rejects a stored segment with surrounding whitespace", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      ...entry,
      postings: [
        { account: "Assets: Cash", debit: 100, credit: 0 },
        { account: "Equity:Opening", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.throws(() => load(file), /segments must not have surrounding whitespace/);
});

test("a slash date or padded month is rejected before a corrupt ledger is read", () => {
  const file = tempFile();
  writeFileSync(file, "{");
  const dated = cli(["add", "2026/01/15", "Rent", "A", "B", "1"], file);
  assert.equal(dated.code, 2);
  assert.match(dated.stderr, /Invalid date "2026\/01\/15"/);
  const asOf = cli(["balance", "--as-of", " 2026-01-31"], file);
  assert.equal(asOf.code, 2);
  assert.match(asOf.stderr, /Invalid date " 2026-01-31"/);
  const month = cli(["report", " 2026-01"], file);
  assert.equal(month.code, 2);
  assert.match(month.stderr, /Invalid month " 2026-01"/);
  assert.throws(() => parseDate("2026/01/15"), /Use YYYY-MM-DD/);
  assert.throws(() => parseMonth(" 2026-01"), /Use YYYY-MM/);
  assert.equal(readFileSync(file, "utf8"), "{");
});

test("a currency symbol or signed amount does not create or change the ledger", () => {
  const file = tempFile();
  for (const amount of ["$10", "+10", "-1", "1,000", "１"]) {
    const res = cli(["add", "2026-01-15", "Rent", "A", "B", amount], file);
    assert.equal(res.code, 2, amount);
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /Invalid amount/);
    assert.equal(existsSync(file), false);
  }
  cli(["add", "2026-01-15", "Rent", "A", "B", "10"], file);
  const before = readFileSync(file, "utf8");
  const again = cli(["add", "2026-01-16", "Next", "A", "B", "$1"], file);
  assert.equal(again.code, 2);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("posting limits stay at two through twenty", () => {
  assert.throws(() => assertPostingCount(0), /at least two postings/);
  assert.throws(() => assertPostingCount(1), /at least two postings/);
  assert.doesNotThrow(() => assertPostingCount(2));
  assert.doesNotThrow(() => assertPostingCount(20));
  assert.throws(() => assertPostingCount(21), /at most 20 postings/);
});

test("store paths reject blanks, flags, and control characters", () => {
  assert.equal(parseStorePath("  book.json  ", "--file"), "book.json");
  assert.throws(() => parseStorePath(" \t ", "--file"), /--file requires a path/);
  assert.throws(() => parseStorePath("--book", "R10_LEDGER_FILE"), /R10_LEDGER_FILE requires a path/);
  assert.throws(() => parseStorePath("bad\npath", "--file"), /--file cannot contain control characters/);
  const file = tempFile();
  writeFileSync(file, "{");
  const res = run(["--file", `${file}\nextra`, "balance"], { env: {} });
  assert.equal(res.code, 2);
  assert.match(res.stderr, /--file cannot contain control characters/);
  assert.equal(readFileSync(file, "utf8"), "{");
});

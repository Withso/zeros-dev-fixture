import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import {
  assertPostingCount,
  buildPostings,
  isRealDate,
  parseAccount,
  parseDate,
  parseDescription,
  parseMonth,
  parseStorePath,
  type PostingInput,
} from "../src/validate/index.ts";
import { cli, tempFile } from "./helpers.ts";

function sides(debits: number, credits: number): PostingInput[] {
  return [
    ...Array.from({ length: debits }, (_, index) => ({
      side: "debit" as const,
      account: `Expenses:E${index}`,
      amount: "1",
    })),
    ...Array.from({ length: credits }, (_, index) => ({
      side: "credit" as const,
      account: `Income:I${index}`,
      amount: "1",
    })),
  ];
}

function flagArgs(debits: number, credits: number): string[] {
  const args = ["add", "--date", "2026-06-01", "--desc", "Many"];
  for (const part of sides(debits, credits)) {
    args.push(part.side === "debit" ? "--debit" : "--credit", part.account, part.amount);
  }
  return args;
}

const baseEntry = {
  id: 1,
  date: "2026-01-15",
  description: "Check",
  postings: [
    { account: "Expenses:Rent", debit: 100, credit: 0 },
    { account: "Assets:Cash", debit: 0, credit: 100 },
  ],
};

test("an account must contain a letter or digit", () => {
  for (const name of ["---", "...", ",,,"]) {
    assert.throws(() => parseAccount(name), /Account must contain a letter or digit/);
  }
});

test("colon segments cannot be empty", () => {
  for (const name of ["Assets::Cash", ":Cash", "Cash:", "Assets: :Cash", "Assets::"]) {
    assert.throws(() => parseAccount(name), /Account must not have empty segments/);
  }
});

test("digit-only and unicode accounts are accepted", () => {
  assert.equal(parseAccount("  1000  "), "1000");
  assert.equal(parseAccount("現金:小口"), "現金:小口");
});

test("add accepts an entry with exactly 20 postings", () => {
  const file = tempFile();
  const added = cli(flagArgs(10, 10), file);
  assert.equal(added.code, 0, added.stderr);
  assert.equal(load(file).entries[0].postings.length, 20);
  assert.match(cli(["balance"], file).stdout, /Total\s+10\.00\s+10\.00$/);
});

test("buildPostings rejects a 21st posting", () => {
  assert.equal(buildPostings(sides(10, 10)).length, 20);
  assert.throws(() => buildPostings(sides(11, 10)), /at most 20 postings/);
});

test("a 21-posting add does not create the ledger", () => {
  const file = tempFile();
  const res = cli(flagArgs(11, 10), file);
  assert.equal(res.code, 2);
  assert.equal(res.stdout, "");
  assert.match(res.stderr, /at most 20 postings/);
  assert.equal(existsSync(file), false);
});

test("load rejects a stored account with no letter or digit", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      ...baseEntry,
      postings: [
        { account: "---", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.throws(() => load(file), /must contain a letter or digit/);
});

test("load rejects a stored account with an empty segment", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      ...baseEntry,
      postings: [
        { account: "Assets::Cash", debit: 100, credit: 0 },
        { account: "Equity:Opening", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.throws(() => load(file), /must not have empty segments/);
});

test("load rejects more than 20 stored postings", () => {
  const file = tempFile();
  const postings = [
    ...Array.from({ length: 11 }, (_, index) => ({ account: `Expenses:E${index}`, debit: 100, credit: 0 })),
    ...Array.from({ length: 10 }, (_, index) => ({ account: `Income:I${index}`, debit: 0, credit: 110 })),
  ];
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{ ...baseEntry, postings }],
  }));
  assert.throws(() => load(file), /can have at most 20 postings/);
});

test("--file rejects a control character before the ledger is read", () => {
  const file = tempFile();
  writeFileSync(file, "{");
  const res = run(["--file", `${file}\nextra`, "balance"], { env: {} });
  assert.equal(res.code, 2);
  assert.equal(res.stdout, "");
  assert.match(res.stderr, /--file cannot contain control characters/);
  assert.equal(readFileSync(file, "utf8"), "{");
});

test("--file trims surrounding whitespace", () => {
  const file = tempFile();
  const res = run(["--file", `  ${file}  `, "add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "10"], {
    env: {},
  });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(load(file).entries[0].description, "Rent");
});

test("R12_LEDGER_FILE rejects a control character", () => {
  const res = run(["balance"], { env: { R12_LEDGER_FILE: "books\n.json" }, home: "/home/unused" });
  assert.equal(res.code, 2);
  assert.match(res.stderr, /R12_LEDGER_FILE cannot contain control characters/);
});

test("a blank R12_LEDGER_FILE uses the home default", () => {
  const home = mkdtempSync(join(tmpdir(), "r12-ledger-home-"));
  after(() => rmSync(home, { recursive: true, force: true }));
  const res = run(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "4"], {
    env: { R12_LEDGER_FILE: " \t " },
    home,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(existsSync(join(home, ".r12-ledger.json")), true);
});

test("digit and unicode accounts are stored", () => {
  const file = tempFile();
  const res = cli(["add", "2026-08-01", "Drawer", "1000", "現金", "2.50"], file);
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(load(file).entries[0].postings.map((posting) => posting.account), ["1000", "現金"]);
});

test("an empty account segment does not change an existing ledger", () => {
  const file = tempFile();
  cli(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  const before = readFileSync(file, "utf8");
  const res = cli(["add", "2026-01-16", "Bad", "Assets::Cash", "Equity:Opening", "1"], file);
  assert.equal(res.code, 2);
  assert.match(res.stderr, /empty segments/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("descriptions and accounts have a length limit", () => {
  const file = tempFile();
  const description = "d".repeat(200);
  const account = "a".repeat(80);
  const added = cli(["add", "2026-01-15", description, account, "Assets:Cash", "1"], file);
  assert.equal(added.code, 0, added.stderr);
  assert.equal(load(file).entries[0].description, description);
  assert.equal(load(file).entries[0].postings[0].account, account);
  const longDescription = cli(["add", "2026-01-16", "d".repeat(201), "A", "B", "1"], file);
  assert.equal(longDescription.code, 2);
  assert.match(longDescription.stderr, /at most 200/);
  const longAccount = cli(["add", "2026-01-16", "Rent", "a".repeat(81), "B", "1"], file);
  assert.equal(longAccount.code, 2);
  assert.match(longAccount.stderr, /at most 80/);
  assert.equal(load(file).entries.length, 1);
});

const storedEntry = {
  id: 1,
  date: "2026-01-15",
  description: "Check",
  postings: [
    { account: "Expenses:Rent", debit: 100, credit: 0 },
    { account: "Assets:Cash", debit: 0, credit: 100 },
  ],
};

test("an account must contain a letter or digit in each segment", () => {
  for (const name of ["Expenses:---", "1000:!!!", "Assets:..."]) {
    assert.throws(() => parseAccount(name), /letter or digit in each segment/);
  }
  assert.equal(parseAccount("1000:現金"), "1000:現金");
});

test("spaces around colons are removed and spaces inside a segment stay", () => {
  assert.equal(parseAccount("  Assets: Cash  "), "Assets:Cash");
  assert.equal(parseAccount("Expenses: Rent"), "Expenses:Rent");
  assert.equal(parseAccount(" Assets : Cash Main "), "Assets:Cash Main");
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
      ...storedEntry,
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
    entries: [{ ...storedEntry, description: "---" }],
  }));
  assert.throws(() => load(file), /description must contain a letter or digit/);
});

test("load rejects a stored segment with surrounding whitespace", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      ...storedEntry,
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
  assert.throws(() => parseStorePath("--book", "R12_LEDGER_FILE"), /R12_LEDGER_FILE requires a path/);
  assert.throws(() => parseStorePath("bad\npath", "--file"), /--file cannot contain control characters/);
  const file = tempFile();
  writeFileSync(file, "{");
  const res = run(["--file", `${file}\nextra`, "balance"], { env: {} });
  assert.equal(res.code, 2);
  assert.match(res.stderr, /--file cannot contain control characters/);
  assert.equal(readFileSync(file, "utf8"), "{");
});

test("years 0000 through 0099 use the written calendar year", () => {
  assert.equal(isRealDate("0099-01-01"), true);
  assert.equal(parseDate("0099-01-01"), "0099-01-01");
  assert.equal(isRealDate("0004-02-29"), true);
  assert.equal(isRealDate("0000-02-29"), true);
  assert.equal(isRealDate("0099-02-29"), false);
  assert.throws(() => parseDate("0099-02-29"), /That calendar date does not exist/);
  const file = tempFile();
  const added = cli(["add", "0099-01-01", "Opening", "Assets:Cash", "Equity:Opening", "1"], file);
  assert.equal(added.code, 0, added.stderr);
  assert.equal(load(file).entries[0].date, "0099-01-01");
});

test("a repeated export month is rejected before a corrupt ledger is read", () => {
  const file = tempFile();
  writeFileSync(file, "{");
  const res = cli(["export", "--month", "2026-01", "--month", "2026-02"], file);
  assert.equal(res.code, 2);
  assert.equal(res.stdout, "");
  assert.match(res.stderr, /--month may only be given once/);
  assert.equal(readFileSync(file, "utf8"), "{");
  const empty = cli(["export", "--month="], file);
  assert.equal(empty.code, 2);
  assert.equal(empty.stderr, "Error: --month requires YYYY-MM.");
  assert.equal(readFileSync(file, "utf8"), "{");
});

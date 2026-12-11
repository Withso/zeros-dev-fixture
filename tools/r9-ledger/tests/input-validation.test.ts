import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { buildPostings, type PostingInput } from "../src/ledger.ts";
import { run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { parseAccount, parseDescription } from "../src/text.ts";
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

test("an account must contain a letter or digit in each segment", () => {
  for (const name of ["---", "...", "Expenses:---", "1000:!!!"]) {
    assert.throws(() => parseAccount(name), /letter or digit in each segment/);
  }
});

test("colon segments cannot be empty", () => {
  for (const name of ["Assets::Cash", ":Cash", "Cash:", "Assets: :", "Assets::"]) {
    assert.throws(() => parseAccount(name), /Account must not have empty segments/);
  }
});

test("spaces around colons are removed", () => {
  assert.equal(parseAccount("  Assets: Cash  "), "Assets:Cash");
  assert.equal(parseAccount("Expenses: Rent"), "Expenses:Rent");
});

test("digit-only and unicode accounts are accepted", () => {
  assert.equal(parseAccount("1000"), "1000");
  assert.equal(parseAccount("現金:小口"), "現金:小口");
});

test("a description must contain a letter or digit", () => {
  assert.throws(() => parseDescription("---"), /Description must contain a letter or digit/);
  assert.throws(() => parseDescription("..."), /Description must contain a letter or digit/);
  assert.equal(parseDescription("  Rent 1  "), "Rent 1");
});

test("add stores a canonical account and rejects a punctuation description", () => {
  const file = tempFile();
  assert.equal(
    cli(["add", "2026-01-15", "Rent", "Assets: Cash", "Equity: Opening", "10"], file).code,
    0,
  );
  assert.deepEqual(load(file).entries[0].postings.map((posting) => posting.account), [
    "Assets:Cash",
    "Equity:Opening",
  ]);
  const rejected = cli(["add", "2026-01-16", "---", "Assets:Cash", "Equity:Opening", "1"], file);
  assert.equal(rejected.code, 2);
  assert.match(rejected.stderr, /Description must contain a letter or digit/);
  assert.equal(load(file).entries.length, 1);
});

test("add accepts exactly 20 postings", () => {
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
  assert.match(res.stderr, /at most 20 postings/);
  assert.equal(existsSync(file), false);
});

test("load rejects a stored account segment without a letter or digit", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      id: 1,
      date: "2026-01-15",
      description: "Check",
      postings: [
        { account: "Expenses:---", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.throws(() => load(file), /letter or digit in each segment/);
});

test("load rejects a stored description that is only punctuation", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      id: 1,
      date: "2026-01-15",
      description: "---",
      postings: [
        { account: "Expenses:Rent", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.throws(() => load(file), /description must contain a letter or digit/);
});

test("--file rejects a control character before the ledger is read", () => {
  const file = tempFile();
  writeFileSync(file, "{");
  const res = run(["--file", `${file}\nextra`, "balance"], { env: {} });
  assert.equal(res.code, 2);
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

test("R9_LEDGER_FILE rejects a control character", () => {
  const res = run(["balance"], { env: { R9_LEDGER_FILE: "books\n.json" }, home: "/home/unused" });
  assert.equal(res.code, 2);
  assert.match(res.stderr, /R9_LEDGER_FILE cannot contain control characters/);
});

test("a blank R9_LEDGER_FILE uses the home default", () => {
  const home = mkdtempSync(join(tmpdir(), "r9-ledger-home-"));
  after(() => rmSync(home, { recursive: true, force: true }));
  const res = run(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "4"], {
    env: { R9_LEDGER_FILE: " \t " },
    home,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(existsSync(join(home, ".r9-ledger.json")), true);
});

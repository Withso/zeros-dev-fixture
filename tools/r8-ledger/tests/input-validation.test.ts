import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { run } from "../src/cli.ts";
import { buildPostings, type PostingInput } from "../src/ledger.ts";
import { load } from "../src/store.ts";
import { parseAccount } from "../src/validate.ts";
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
  for (const name of ["---", "...", ",,,", ":::"]) {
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

test("R8_LEDGER_FILE rejects a control character", () => {
  const res = run(["balance"], { env: { R8_LEDGER_FILE: "books\n.json" }, home: "/home/unused" });
  assert.equal(res.code, 2);
  assert.match(res.stderr, /R8_LEDGER_FILE cannot contain control characters/);
});

test("a blank R8_LEDGER_FILE uses the home default", () => {
  const home = mkdtempSync(join(tmpdir(), "r8-ledger-home-"));
  after(() => rmSync(home, { recursive: true, force: true }));
  const res = run(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "4"], {
    env: { R8_LEDGER_FILE: " \t " },
    home,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(existsSync(join(home, ".r8-ledger.json")), true);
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

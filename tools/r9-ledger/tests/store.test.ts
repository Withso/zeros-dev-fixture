import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { emptyData, load, resolveStorePath, save } from "../src/store.ts";
import { tempFile } from "./helpers.ts";

const entry = {
  id: 1,
  date: "2026-01-15",
  description: "January rent",
  postings: [
    { account: "Expenses:Rent", debit: 120000, credit: 0 },
    { account: "Assets:Cash", debit: 0, credit: 120000 },
  ],
};

test("load returns empty data when the file is missing or blank", () => {
  assert.deepEqual(load(tempFile()), emptyData());
  const blank = tempFile();
  writeFileSync(blank, "\n  \n");
  assert.deepEqual(load(blank), emptyData());
});

test("save then load round-trips and removes the temporary file", () => {
  const file = tempFile();
  const data = { nextId: 2, entries: [entry] };
  save(file, data);
  assert.deepEqual(load(file), data);
  assert.equal(readFileSync(file, "utf8"), JSON.stringify(data, null, 2) + "\n");
});

test("save creates missing parent directories", () => {
  const file = join(tempFile(), "nested", "book.json");
  save(file, emptyData());
  assert.deepEqual(load(file), emptyData());
});

test("load repairs a low nextId and rejects unbalanced or unreadable files", () => {
  const low = tempFile();
  writeFileSync(low, JSON.stringify({ nextId: 1, entries: [{ ...entry, id: 4 }] }));
  assert.equal(load(low).nextId, 5);
  const bad = tempFile();
  writeFileSync(bad, "{not json");
  assert.throws(() => load(bad), /Could not parse/);
  const unbalanced = tempFile();
  writeFileSync(unbalanced, JSON.stringify({
    entries: [{
      ...entry,
      postings: [
        { account: "A", debit: 1000, credit: 0 },
        { account: "B", debit: 0, credit: 900 },
      ],
    }],
  }));
  assert.throws(() => load(unbalanced), /debits \(10\.00\) must equal credits \(9\.00\)/);
  const dir = tempFile("ledger-dir");
  mkdirSync(dir);
  assert.throws(() => load(dir), /directory, not a ledger file/);
});

test("resolveStorePath prefers --file, then R9_LEDGER_FILE, then the home default", () => {
  assert.equal(
    resolveStorePath({ file: "rel/book.json", env: { R9_LEDGER_FILE: "/env/book.json" }, home: "/home/x" }),
    resolve("rel/book.json"),
  );
  assert.equal(
    resolveStorePath({ env: { R9_LEDGER_FILE: "" }, home: "/home/x" }),
    join("/home/x", ".r9-ledger.json"),
  );
  assert.equal(resolveStorePath({ env: {}, home: "/home/x" }), join("/home/x", ".r9-ledger.json"));
});

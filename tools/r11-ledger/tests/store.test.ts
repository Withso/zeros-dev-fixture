import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { emptyData, load, resolveStorePath, save, type LedgerData } from "../src/store.ts";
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

test("load returns empty data when the file is missing, empty, or whitespace", () => {
  assert.deepEqual(load(tempFile()), emptyData());
  const empty = tempFile();
  writeFileSync(empty, "");
  assert.deepEqual(load(empty), emptyData());
  const blank = tempFile();
  writeFileSync(blank, "\n  \n");
  assert.deepEqual(load(blank), emptyData());
});

test("save then load round-trips the schema and removes the temporary file", () => {
  const file = tempFile();
  const data: LedgerData = { nextId: 2, entries: [entry] };
  save(file, data);
  assert.deepEqual(load(file), data);
  const raw = readFileSync(file, "utf8");
  assert.equal(raw, JSON.stringify(data, null, 2) + "\n");
  assert.deepEqual(readdirSync(join(file, "..")).filter((name) => name.includes(".tmp")), []);
});

test("save creates missing parent directories and replaces an existing file", () => {
  const file = join(tempFile(), "nested", "book.json");
  save(file, emptyData());
  assert.deepEqual(load(file), emptyData());
  save(file, { nextId: 2, entries: [entry] });
  assert.equal(load(file).entries[0].description, "January rent");
});

test("save reports a write failure when a parent path is a file", () => {
  const parent = tempFile("not-a-dir");
  writeFileSync(parent, "x");
  assert.throws(() => save(join(parent, "book.json"), emptyData()), /Could not write/);
});

test("load repairs a nextId that would reuse an id and keeps a larger one", () => {
  const low = tempFile();
  writeFileSync(low, JSON.stringify({ nextId: 1, entries: [{ ...entry, id: 4 }] }));
  assert.equal(load(low).nextId, 5);
  const missing = tempFile();
  writeFileSync(missing, JSON.stringify({ entries: [{ ...entry, id: 4 }] }));
  assert.equal(load(missing).nextId, 5);
  const high = tempFile();
  writeFileSync(high, JSON.stringify({ nextId: 10, entries: [{ ...entry, id: 4 }] }));
  assert.equal(load(high).nextId, 10);
  const bare = tempFile();
  writeFileSync(bare, JSON.stringify({ entries: [] }));
  assert.equal(load(bare).nextId, 1);
});

test("load rejects a ledger that breaks the schema or the double-entry rule", () => {
  const tooMany = Array.from({ length: 21 }, () => ({ account: "A", debit: 1, credit: 0 }));
  const cases: Array<[unknown, RegExp]> = [
    ["{not json", /Could not parse/],
    [[], /missing "entries" array/],
    [{ nextId: 1 }, /missing "entries" array/],
    [{}, /missing "entries" array/],
    [null, /missing "entries" array/],
    [{ nextId: 0, entries: [] }, /nextId must be a positive integer/],
    [{ nextId: 1.5, entries: [] }, /nextId must be a positive integer/],
    [{ nextId: "1", entries: [] }, /nextId must be a positive integer/],
    [{ entries: [null] }, /entries\[0\] is not an object/],
    [{ entries: [{ ...entry, id: 0 }] }, /id must be a positive integer/],
    [{ entries: [{ ...entry, id: 1.5 }] }, /id must be a positive integer/],
    [{ entries: [entry, { ...entry }] }, /duplicate entry id 1/],
    [{ entries: [{ ...entry, date: "2026-02-29" }] }, /not a real calendar date/],
    [{ entries: [{ ...entry, description: " Rent" }] }, /surrounding whitespace/],
    [{ entries: [{ ...entry, description: "d".repeat(201) }] }, /at most 200 characters/],
    [{ entries: [{ ...entry, postings: [entry.postings[0]] }] }, /at least two postings/],
    [{ entries: [{ ...entry, postings: "nope" }] }, /at least two postings/],
    [{ entries: [{ ...entry, postings: tooMany }] }, /at most 20 postings/],
    [
      { entries: [{ ...entry, postings: [{ account: "A", debit: 1.5, credit: 0 }, entry.postings[1]] }] },
      /debit must be a nonnegative integer/,
    ],
    [
      { entries: [{ ...entry, postings: [{ account: "A", debit: -1, credit: 0 }, entry.postings[1]] }] },
      /debit must be a nonnegative integer/,
    ],
    [
      { entries: [{ ...entry, postings: [{ account: "A", debit: "100", credit: 0 }, entry.postings[1]] }] },
      /debit must be a nonnegative integer/,
    ],
    [
      {
        entries: [{
          ...entry,
          postings: [
            { account: "A", debit: 1000, credit: 0 },
            { account: "B", debit: 0, credit: 900 },
          ],
        }],
      },
      /debits \(10\.00\) must equal credits \(9\.00\)/,
    ],
    [
      {
        entries: [{
          ...entry,
          postings: [
            { account: "A", debit: 100, credit: 100 },
            { account: "B", debit: 0, credit: 100 },
          ],
        }],
      },
      /must be either a debit or a credit/,
    ],
    [
      {
        entries: [{
          ...entry,
          postings: [
            { account: "A", debit: 0, credit: 0 },
            { account: "B", debit: 100, credit: 0 },
          ],
        }],
      },
      /must be either a debit or a credit/,
    ],
    [
      { entries: [{ ...entry, postings: [{ account: " Cash", debit: 1, credit: 0 }, { account: "B", debit: 0, credit: 1 }] }] },
      /surrounding whitespace/,
    ],
    [
      { entries: [{ ...entry, postings: [{ account: "A::B", debit: 1, credit: 0 }, { account: "B", debit: 0, credit: 1 }] }] },
      /empty segments/,
    ],
    [
      {
        entries: [{
          ...entry,
          postings: [
            { account: "A", debit: Number.MAX_SAFE_INTEGER, credit: 0 },
            { account: "B", debit: Number.MAX_SAFE_INTEGER, credit: 0 },
            { account: "C", debit: 0, credit: Number.MAX_SAFE_INTEGER },
            { account: "D", debit: 0, credit: Number.MAX_SAFE_INTEGER },
          ],
        }],
      },
      /Amount overflow/,
    ],
    [
      {
        entries: [{
          ...entry,
          id: Number.MAX_SAFE_INTEGER,
        }],
      },
      /nextId overflow/,
    ],
  ];
  for (const [body, pattern] of cases) {
    const file = tempFile();
    writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body));
    assert.throws(() => load(file), pattern);
  }
});

test("load rejects a directory path", () => {
  const dir = tempFile("ledger-dir");
  mkdirSync(dir);
  assert.throws(() => load(dir), /directory, not a ledger file/);
});

test("load drops unknown fields from the value it returns", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    note: "drop",
    entries: [{
      ...entry,
      memo: "drop",
      postings: [
        { account: "Expenses:Rent", debit: 120000, credit: 0, note: "drop" },
        { account: "Assets:Cash", debit: 0, credit: 120000 },
      ],
    }],
  }));
  const data = load(file);
  assert.deepEqual(Object.keys(data).sort(), ["entries", "nextId"]);
  assert.equal((data.entries[0] as { memo?: string }).memo, undefined);
  assert.deepEqual(Object.keys(data.entries[0].postings[0]).sort(), ["account", "credit", "debit"]);
});

test("resolveStorePath prefers --file, then R11_LEDGER_FILE, then the home default", () => {
  assert.equal(
    resolveStorePath({ file: "rel/book.json", env: { R11_LEDGER_FILE: "/env/book.json" }, home: "/home/x" }),
    resolve("rel/book.json"),
  );
  assert.equal(
    resolveStorePath({ env: { R11_LEDGER_FILE: "env/book.json" }, home: "/home/x" }),
    resolve("env/book.json"),
  );
  assert.equal(
    resolveStorePath({ env: { R11_LEDGER_FILE: "  env/book.json  " }, home: "/home/x" }),
    resolve("env/book.json"),
  );
  assert.equal(
    resolveStorePath({ env: { R11_LEDGER_FILE: "" }, home: "/home/x" }),
    join("/home/x", ".r11-ledger.json"),
  );
  assert.equal(
    resolveStorePath({ env: { R11_LEDGER_FILE: "   " }, home: "/home/x" }),
    join("/home/x", ".r11-ledger.json"),
  );
  assert.equal(resolveStorePath({ env: {}, home: "/home/x" }), join("/home/x", ".r11-ledger.json"));
  assert.throws(
    () => resolveStorePath({ env: { R11_LEDGER_FILE: "bad\npath" }, home: "/home/x" }),
    /R11_LEDGER_FILE cannot contain control characters/,
  );
});

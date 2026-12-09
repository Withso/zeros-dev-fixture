import assert from "node:assert/strict";
import { test } from "node:test";
import { UsageError } from "../src/errors.ts";
import {
  assertPostingCount,
  isRealDate,
  parseAccount,
  parseDate,
  parseDescription,
  parseMonth,
  parseStorePath,
} from "../src/validate.ts";

test("calendar dates accept leap days and years 0–99", () => {
  for (const raw of ["2026-01-15", "2024-02-29", "2000-02-29", "0099-01-01", "0001-01-01", "9999-12-31"]) {
    assert.equal(isRealDate(raw), true, raw);
    assert.equal(parseDate(raw), raw);
  }
  for (const raw of ["2026-02-29", "1900-02-29", "2026-04-31", "2026-00-01", "2026-13-01", "2026-11-31"]) {
    assert.equal(isRealDate(raw), false, raw);
    assert.throws(() => parseDate(raw), new RegExp(`Invalid date "${raw}". That calendar date does not exist`));
  }
  assert.throws(() => parseDate("02-29-2026"), /Use YYYY-MM-DD/);
  assert.throws(() => parseDate("2026-1-01"), /Use YYYY-MM-DD/);
});

test("months are YYYY-MM", () => {
  assert.equal(parseMonth("2026-01"), "2026-01");
  assert.equal(parseMonth("2026-12"), "2026-12");
  for (const raw of ["2026-13", "2026-00", "2026-1", "2026-01-01", "January"]) {
    assert.throws(() => parseMonth(raw), new RegExp(`Invalid month "${raw}". Use YYYY-MM`));
  }
});

test("descriptions and accounts are trimmed, bounded, and segmented", () => {
  assert.equal(parseDescription("  January rent  "), "January rent");
  assert.equal(parseDescription("d".repeat(200)), "d".repeat(200));
  assert.throws(() => parseDescription("   "), /Description is required/);
  assert.throws(() => parseDescription("bad\ndesc"), /Description cannot contain control characters/);
  assert.throws(() => parseDescription("d".repeat(201)), /Description must be at most 200 characters/);

  assert.equal(parseAccount("  Assets:Cash  "), "Assets:Cash");
  assert.equal(parseAccount("東京"), "東京");
  assert.equal(parseAccount("a".repeat(80)), "a".repeat(80));
  assert.throws(() => parseAccount("   "), /Account is required/);
  assert.throws(() => parseAccount("A\nB"), /Account cannot contain control characters/);
  assert.throws(() => parseAccount("a".repeat(81)), /Account must be at most 80 characters/);
  assert.throws(() => parseAccount("***"), /Account must contain a letter or digit/);
  assert.throws(() => parseAccount("A::B"), /Account must not have empty segments/);
  assert.throws(() => parseAccount(":Cash"), /Account must not have empty segments/);
  assert.throws(() => parseAccount("Cash:"), /Account must not have empty segments/);
});

test("store paths reject blanks, flags, and control characters", () => {
  assert.equal(parseStorePath("  book.json  ", "--file"), "book.json");
  assert.throws(() => parseStorePath("   ", "--file"), (error: unknown) => {
    assert.ok(error instanceof UsageError);
    assert.equal((error as Error).message, "--file requires a path.");
    return true;
  });
  assert.throws(() => parseStorePath("--book", "R10_LEDGER_FILE"), /R10_LEDGER_FILE requires a path/);
  assert.throws(() => parseStorePath("bad\npath", "--file"), /--file cannot contain control characters/);
});

test("an entry has from 2 to 20 postings", () => {
  assert.throws(() => assertPostingCount(1), /at least two postings/);
  assert.doesNotThrow(() => assertPostingCount(2));
  assert.doesNotThrow(() => assertPostingCount(20));
  assert.throws(() => assertPostingCount(21), /at most 20 postings/);
});

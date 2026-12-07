import assert from "node:assert/strict";
import { test } from "node:test";
import { UsageError } from "../src/errors.ts";
import {
  MAX_ACCOUNT,
  MAX_DESCRIPTION,
  parseAccount,
  parseDate,
  parseDescription,
  parseMonth,
  textIssue,
} from "../src/validate.ts";

test("dates must be real calendar dates in YYYY-MM-DD form", () => {
  assert.equal(parseDate("2024-02-29"), "2024-02-29");
  assert.equal(parseDate("2026-01-31"), "2026-01-31");
  assert.throws(() => parseDate("2026-02-29"), /That calendar date does not exist/);
  assert.throws(() => parseDate("2026-04-31"), /That calendar date does not exist/);
  assert.throws(() => parseDate("2026-13-01"), /That calendar date does not exist/);
  for (const raw of ["15-01-2026", "2026-1-15", "2026-01-1", "2026-01-15T00:00:00", "2026/01/15"]) {
    assert.throws(() => parseDate(raw), (error: unknown) => {
      assert.ok(error instanceof UsageError);
      assert.match((error as Error).message, new RegExp(`Invalid date "${raw}". Use YYYY-MM-DD`));
      return true;
    });
  }
});

test("months must be YYYY-MM", () => {
  assert.equal(parseMonth("2026-01"), "2026-01");
  assert.equal(parseMonth("2026-12"), "2026-12");
  for (const raw of ["2026-1", "2026-00", "2026-13", "2026-01-01", "26-01"]) {
    assert.throws(() => parseMonth(raw), new RegExp(`Invalid month "${raw}". Use YYYY-MM`));
  }
});

test("descriptions and accounts are trimmed, bounded, and free of control characters", () => {
  assert.equal(parseDescription("  January rent  "), "January rent");
  assert.equal(parseDescription("a".repeat(MAX_DESCRIPTION)), "a".repeat(MAX_DESCRIPTION));
  assert.equal(parseAccount("  Assets:Cash  "), "Assets:Cash");
  assert.equal(parseAccount("現金"), "現金");
  assert.equal(parseAccount("a".repeat(MAX_ACCOUNT)), "a".repeat(MAX_ACCOUNT));
  assert.throws(() => parseDescription("   "), /Description is required/);
  assert.equal(parseAccount("cash\n"), "cash");
  assert.throws(() => parseDescription("rent\nnow"), /Description cannot contain control characters/);
  assert.throws(() => parseDescription("bad\tname"), /Description cannot contain control characters/);
  assert.throws(() => parseDescription("a".repeat(MAX_DESCRIPTION + 1)), /at most 200 characters/);
  assert.throws(() => parseAccount("  "), /Account is required/);
  assert.throws(() => parseAccount("cas\nh"), /Account cannot contain control characters/);
  assert.throws(() => parseAccount("a".repeat(MAX_ACCOUNT + 1)), /at most 80 characters/);
});

test("stored text must already be canonical", () => {
  assert.equal(textIssue("Rent", "entries[0].description", MAX_DESCRIPTION), null);
  assert.match(textIssue(" Rent", "entries[0].description", MAX_DESCRIPTION) ?? "", /surrounding whitespace/);
  assert.match(textIssue("", "entries[0].account", MAX_ACCOUNT) ?? "", /non-empty/);
  assert.match(textIssue(12, "entries[0].account", MAX_ACCOUNT) ?? "", /must be a string/);
});

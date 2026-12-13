import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidDate, localDate } from "../src/dates.ts";

test("isValidDate accepts real calendar dates only", () => {
  assert.equal(isValidDate("2026-12-06"), true);
  assert.equal(isValidDate("2024-02-29"), true);
  assert.equal(isValidDate("2026-02-29"), false);
  assert.equal(isValidDate("2026-02-31"), false);
  assert.equal(isValidDate("2026-13-01"), false);
  assert.equal(isValidDate("2026-00-10"), false);
  assert.equal(isValidDate("2026-1-01"), false);
  assert.equal(isValidDate("2026-12-06T00:00:00Z"), false);
  assert.equal(isValidDate("06-12-2026"), false);
});

test("localDate formats the local calendar day", () => {
  assert.equal(localDate(new Date(2026, 0, 2, 15, 4)), "2026-01-02");
  assert.equal(localDate(new Date(2026, 11, 6, 0, 0)), "2026-12-06");
});

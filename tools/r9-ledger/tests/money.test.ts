import assert from "node:assert/strict";
import { test } from "node:test";
import { UsageError } from "../src/errors.ts";
import { addCents, formatAmount, parseAmount } from "../src/money.ts";

test("parseAmount accepts whole numbers and one or two decimal places", () => {
  assert.equal(parseAmount("1"), 100);
  assert.equal(parseAmount("10.5"), 1050);
  assert.equal(parseAmount("0.01"), 1);
  assert.equal(parseAmount("0.10"), 10);
  assert.equal(parseAmount("90071992547409.91"), Number.MAX_SAFE_INTEGER);
});

test("parseAmount rejects blank, signed, padded, and imprecise amounts", () => {
  for (const raw of ["0", "0.00", "1.001", "-1", "01", "1e2", "", "1,000", "90071992547409.92"]) {
    assert.throws(() => parseAmount(raw), (error: unknown) => {
      assert.ok(error instanceof UsageError);
      assert.match((error as Error).message, /Invalid amount/);
      return true;
    });
  }
});

test("formatAmount uses two decimal places without binary rounding", () => {
  assert.equal(formatAmount(0), "0.00");
  assert.equal(formatAmount(1), "0.01");
  assert.equal(formatAmount(1050), "10.50");
  assert.equal(formatAmount(parseAmount("0.10") + parseAmount("0.20")), "0.30");
  assert.throws(() => addCents(Number.MAX_SAFE_INTEGER, 1), /Amount overflow/);
});

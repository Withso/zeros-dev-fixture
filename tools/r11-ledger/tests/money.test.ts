import assert from "node:assert/strict";
import { test } from "node:test";
import { UsageError } from "../src/errors.ts";
import { addCents, formatAmount, parseAmount, subtractCents } from "../src/money.ts";

test("parseAmount accepts whole numbers and one or two decimal places", () => {
  const cases: Array<[string, number]> = [
    ["1", 100],
    ["1.0", 100],
    ["1.00", 100],
    ["1.01", 101],
    ["1.10", 110],
    ["0.1", 10],
    ["0.01", 1],
    ["0.10", 10],
    ["0.50", 50],
    ["10", 1000],
    ["10.5", 1050],
    ["90071992547409.91", Number.MAX_SAFE_INTEGER],
  ];
  for (const [raw, cents] of cases) assert.equal(parseAmount(raw), cents);
});

test("parseAmount rejects blank, signed, padded, and imprecise amounts", () => {
  for (const raw of [
    "0",
    "0.0",
    "0.00",
    "0.000",
    "1.001",
    "-1",
    "+1",
    "1.",
    ".5",
    "01",
    "00.50",
    "1e2",
    "1E2",
    "10 ",
    " 10",
    "10.2.3",
    "",
    "ten",
    "NaN",
    "Infinity",
    "--1",
    "1,000",
    "90071992547409.92",
    "900719925474099.91",
  ]) {
    assert.throws(() => parseAmount(raw), (error: unknown) => {
      assert.ok(error instanceof UsageError);
      assert.match((error as Error).message, new RegExp(`Invalid amount "${raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
      return true;
    });
  }
});

test("formatAmount uses two decimal places without binary rounding", () => {
  assert.equal(formatAmount(0), "0.00");
  assert.equal(formatAmount(1), "0.01");
  assert.equal(formatAmount(10), "0.10");
  assert.equal(formatAmount(100), "1.00");
  assert.equal(formatAmount(1050), "10.50");
  assert.equal(formatAmount(-1050), "-10.50");
  assert.equal(formatAmount(Number.MAX_SAFE_INTEGER), "90071992547409.91");
  assert.equal(formatAmount(parseAmount("0.10") + parseAmount("0.20")), "0.30");
});

test("cent arithmetic stays inside safe integers", () => {
  assert.equal(addCents(10, 20), 30);
  assert.equal(subtractCents(0, 1), -1);
  assert.throws(() => addCents(Number.MAX_SAFE_INTEGER, 1), /Amount overflow/);
  assert.throws(() => subtractCents(Number.MAX_SAFE_INTEGER, -1), /Amount overflow/);
  assert.throws(() => formatAmount(Number.MAX_SAFE_INTEGER + 2), /Amount overflow/);
});

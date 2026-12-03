import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeCsv } from "../src/index.js";
import { invalidCsvCases } from "./parser-cases.js";

test("computes numeric statistics and counts repeated text values", () => {
  assert.deepEqual(analyzeCsv("value,label\n2,red\n4,blue\n,red\n6,\n"), [
    { column: "value", count: 3, min: 2, max: 6, mean: 4, distinct: 3 },
    { column: "label", count: 3, min: null, max: null, mean: null, distinct: 2 },
  ]);
});

test("handles quoted commas, escaped quotes, and embedded newlines", () => {
  const csv = 'name,note\n"Chen, Wei","said ""hello"""\nAlice,"line 1\nline 2"\n';
  assert.deepEqual(analyzeCsv(csv), [
    { column: "name", count: 2, min: null, max: null, mean: null, distinct: 2 },
    { column: "note", count: 2, min: null, max: null, mean: null, distinct: 2 },
  ]);
});

test("accepts a UTF-8 BOM, CRLF, blank lines, and no final newline", () => {
  assert.deepEqual(analyzeCsv("\uFEFFvalue\r\n\r\n1\r\n3"), [
    { column: "value", count: 2, min: 1, max: 3, mean: 2, distinct: 2 },
  ]);
});

test("excludes empty and whitespace-only cells from count and distinct", () => {
  assert.deepEqual(analyzeCsv('value,empty\n"",\n"   "," "\n0,\n'), [
    { column: "value", count: 1, min: 0, max: 0, mean: 0, distinct: 1 },
    { column: "empty", count: 0, min: null, max: null, mean: null, distinct: 0 },
  ]);
});

test("uses finite decimal and scientific values for numeric aggregates in mixed columns", () => {
  const csv = "value\n+1\n-2.5\n.5\n1e2\n0\n0x10\nNaN\nInfinity\n1e309\ntext\n";
  assert.deepEqual(analyzeCsv(csv), [
    { column: "value", count: 10, min: -2.5, max: 100, mean: 19.8, distinct: 10 },
  ]);
});

test("distinct counts preserve text spelling and surrounding whitespace", () => {
  assert.deepEqual(analyzeCsv(" value \n1\n1.0\n 1 \n1\n"), [
    { column: "value", count: 4, min: 1, max: 1, mean: 1, distinct: 3 },
  ]);
});

test("header-only input returns zero counts and null numeric aggregates", () => {
  assert.deepEqual(analyzeCsv("a,b\n"), [
    { column: "a", count: 0, min: null, max: null, mean: null, distinct: 0 },
    { column: "b", count: 0, min: null, max: null, mean: null, distinct: 0 },
  ]);
});

test("keeps numeric means finite for extreme finite inputs", () => {
  assert.deepEqual(analyzeCsv("value\n1e308\n1e308\n"), [
    { column: "value", count: 2, min: 1e308, max: 1e308, mean: 1e308, distinct: 1 },
  ]);
  assert.deepEqual(analyzeCsv("value\n-1e308\n1e308\n"), [
    { column: "value", count: 2, min: -1e308, max: 1e308, mean: 0, distinct: 2 },
  ]);
});

test("rejects input with no header", () => {
  for (const csv of ["", "\n\r\n", "\uFEFF"]) {
    assert.throws(() => analyzeCsv(csv), /must contain a header row/);
  }
});

test("rejects empty or duplicate column names after trimming", () => {
  assert.throws(() => analyzeCsv("name, \nAlice,1\n"), /Column 2 has an empty header/);
  assert.throws(() => analyzeCsv("name, name \nAlice,Bob\n"), /Duplicate column name/);
});

for (const { name, csv, diagnostic } of invalidCsvCases) {
  test(`rejects ${name} with a useful diagnostic`, () => {
    assert.throws(() => analyzeCsv(csv), { message: diagnostic });
  });
}

test("accepts escaped quotes, quoted CRLF, and an empty final field", () => {
  const csv = 'a,b\r\n1,"has ""quotes"" and, commas\r\nand lines"\r\n2,';
  assert.deepEqual(analyzeCsv(csv), [
    { column: "a", count: 2, min: 1, max: 2, mean: 1.5, distinct: 2 },
    { column: "b", count: 1, min: null, max: null, mean: null, distinct: 1 },
  ]);
});

test("preserves entirely empty records with the correct number of fields", () => {
  assert.deepEqual(analyzeCsv('a,b\n"",\n,\n'), [
    { column: "a", count: 0, min: null, max: null, mean: null, distinct: 0 },
    { column: "b", count: 0, min: null, max: null, mean: null, distinct: 0 },
  ]);
});

test("accepts a doubled quote followed by a closing quote at EOF", () => {
  assert.deepEqual(analyzeCsv('a\n""""'), [
    { column: "a", count: 1, min: null, max: null, mean: null, distinct: 1 },
  ]);
});

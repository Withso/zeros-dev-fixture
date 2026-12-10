import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { analyzeCsv, groupCsv, selectColumns, type ColumnStats } from "../src/stats.ts";

const fixtureDir = join(import.meta.dirname, "fixtures");
const readFixture = (name: string) => readFile(join(fixtureDir, name), "utf8");

const empty = (column: string): ColumnStats => ({
  column,
  count: 0,
  min: null,
  max: null,
  mean: null,
  median: null,
  distinct: 0,
});

const text = (column: string, count: number, distinct: number): ColumnStats => ({
  column,
  count,
  min: null,
  max: null,
  mean: null,
  median: null,
  distinct,
});

test("people fixture counts text and averages ages", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("people.csv")), [
    text("name", 4, 4),
    { column: "age", count: 4, min: 30, max: 45, mean: 36.75, median: 36, distinct: 3 },
    text("city", 4, 3),
  ]);
});

test("numbers fixture covers even and odd medians and ignores non-numbers", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("numbers.csv")), [
    { column: "even", count: 4, min: 1, max: 4, mean: 2.5, median: 2.5, distinct: 4 },
    { column: "signed", count: 3, min: -5, max: 2, mean: -4 / 3, median: -1, distinct: 3 },
    { column: "mixed", count: 10, min: -2.5, max: 100, mean: 19.8, median: 0.5, distinct: 10 },
  ]);
});

test("whitespace fixture trims numbers but keeps raw text for distinct", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("whitespace.csv")), [
    { column: "value", count: 4, min: 1, max: 10, mean: 3.25, median: 1, distinct: 4 },
  ]);
});

test("empty cells, empty records, and a header-only file contribute nothing", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("empty-cells.csv")), [
    { column: "value", count: 1, min: 0, max: 0, mean: 0, median: 0, distinct: 1 },
    empty("empty"),
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("empty-records.csv")), [empty("a"), empty("b")]);
  assert.deepEqual(analyzeCsv(await readFixture("header-only.csv")), [empty("name"), empty("age")]);
});

test("quoted fixtures count text and leave numeric stats empty", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("quoted.csv")), [
    text("name", 2, 2),
    text("note", 2, 2),
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("quoted-crlf.csv")), [
    { column: "a", count: 2, min: 1, max: 2, mean: 1.5, median: 1.5, distinct: 2 },
    text("b", 1, 1),
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("quotes-eof.csv")), [text("a", 1, 1)]);
});

test("blank lines, a BOM, and extreme finite values stay numeric", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("blanks.csv")), [
    { column: "a", count: 2, min: 1, max: 3, mean: 2, median: 2, distinct: 2 },
    { column: "b", count: 2, min: 2, max: 4, mean: 3, median: 3, distinct: 2 },
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("breaks.csv")), [
    { column: "value", count: 2, min: 1, max: 3, mean: 2, median: 2, distinct: 2 },
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("extremes.csv")), [
    { column: "high", count: 2, min: 1e308, max: 1e308, mean: 1e308, median: 1e308, distinct: 1 },
    { column: "span", count: 2, min: -1e308, max: 1e308, mean: 0, median: 0, distinct: 2 },
  ]);
});

test("a multiline header keeps its newline in the column name", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("multiline-header.csv")), [
    text("line\nbreak", 1, 1),
    { column: "value", count: 1, min: 1, max: 1, mean: 1, median: 1, distinct: 1 },
  ]);
});

test("signed zero is reported as zero", () => {
  assert.deepEqual(analyzeCsv("n\n-0\n0\n"), [
    { column: "n", count: 2, min: 0, max: 0, mean: 0, median: 0, distinct: 2 },
  ]);
});

const numeric = (
  column: string,
  count: number,
  min: number,
  max: number,
  mean: number,
  median: number,
  distinct: number,
): ColumnStats => ({ column, count, min, max, mean, median, distinct });

test("reads tab and semicolon separators", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("scores.tsv"), "\t"), [
    text("name", 3, 3),
    numeric("score", 3, 1, 3, 2, 2, 3),
    text("city", 3, 2),
  ]);
  assert.deepEqual(groupCsv(await readFixture("semicolon.csv"), "name", ";"), [
    {
      group: "widget",
      columns: [text("name", 1, 1), text("note", 1, 1), numeric("qty", 1, 2, 2, 2, 2, 1)],
    },
    {
      group: "gizmo",
      columns: [text("name", 1, 1), text("note", 1, 1), numeric("qty", 1, 4, 4, 4, 4, 1)],
    },
  ]);
});

test("selects columns in the requested order and drops repeats", async () => {
  const stats = analyzeCsv(await readFixture("people.csv"));
  assert.deepEqual(
    selectColumns(stats, ["age", "name", "age"]).map((stat) => stat.column),
    ["age", "name"],
  );
  assert.equal(selectColumns(stats, ["age"])[0]?.median, 36);
  assert.throws(() => selectColumns(stats, ["Age"]), { message: 'Unknown column "Age".' });
});

test("groups people by city in the order values first appear", async () => {
  assert.deepEqual(groupCsv(await readFixture("people.csv"), "city"), [
    {
      group: "London",
      columns: [
        text("name", 2, 2),
        numeric("age", 2, 30, 36, 33, 33, 2),
        text("city", 2, 1),
      ],
    },
    {
      group: "New York",
      columns: [text("name", 1, 1), numeric("age", 1, 45, 45, 45, 45, 1), text("city", 1, 1)],
    },
    {
      group: "Beijing",
      columns: [text("name", 1, 1), numeric("age", 1, 36, 36, 36, 36, 1), text("city", 1, 1)],
    },
  ]);
});

test("group labels trim whitespace and keep a blank group", async () => {
  assert.deepEqual(groupCsv(await readFixture("groups.csv"), "team"), [
    {
      group: "red",
      columns: [text("team", 2, 1), numeric("score", 2, 1, 5, 3, 3, 2)],
    },
    {
      group: "blue",
      columns: [text("team", 2, 2), numeric("score", 2, 4, 10, 7, 7, 2)],
    },
    {
      group: "",
      columns: [empty("team"), numeric("score", 2, 2, 7, 4.5, 4.5, 2)],
    },
  ]);
  assert.deepEqual(groupCsv(await readFixture("header-only.csv"), "name"), []);
  assert.throws(() => groupCsv("city,n\nLondon,1\n", "City"), { message: 'Unknown column "City".' });
});

test("rejects a missing header, a blank header, and a duplicate name", async () => {
  for (const name of ["empty.csv", "blank.csv"]) {
    const csv = await readFixture(name);
    assert.throws(() => analyzeCsv(csv), /must contain a header row/, name);
  }
  const emptyHeader = await readFixture("invalid/empty-header.csv");
  assert.throws(() => analyzeCsv(emptyHeader), /Column 2 has an empty header/);
  assert.throws(() => analyzeCsv(",b\n1,2\n"), /Column 1 has an empty header/);
  const duplicate = await readFixture("invalid/duplicate-header.csv");
  assert.throws(() => analyzeCsv(duplicate), /Duplicate column name: "name"/);
  assert.throws(
    () => analyzeCsv('"say ""hi""","say ""hi"""\n1,2\n'),
    { message: `Duplicate column name: ${JSON.stringify('say "hi"')}.` },
  );
});

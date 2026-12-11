import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { analyzeCsv, groupCsv, selectColumns, type ColumnStats } from "../src/stats.ts";

const fixtureDir = join(import.meta.dirname, "fixtures");
const readFixture = (name: string) => readFile(join(fixtureDir, name), "utf8");

const empty = (column: string, nulls: number): ColumnStats => ({
  column,
  count: 0,
  nulls,
  nums: 0,
  sum: null,
  mean: null,
  median: null,
  stdev: null,
  min: null,
  max: null,
  distinct: 0,
  mode: null,
  freq: null,
  q1: null,
  q3: null,
  len: null,
  range: null,
});

const text = (column: string, count: number, distinct: number, mode: string, freq: number, nulls: number, len: number): ColumnStats => ({
  column,
  count,
  nulls,
  nums: 0,
  sum: null,
  mean: null,
  median: null,
  stdev: null,
  min: null,
  max: null,
  distinct,
  mode,
  freq,
  q1: null,
  q3: null,
  len,
  range: null,
});

const numeric = (
  column: string,
  count: number,
  mean: number,
  median: number,
  min: number,
  max: number,
  distinct: number,
  sum: number | null,
  stdev: number | null,
  mode: string,
  freq: number,
  q1: number,
  q3: number,
  nulls: number,
  len: number,
  nums: number,
  range: number | null,
): ColumnStats => ({ column, count, nulls, nums, sum, mean, q1, median, q3, stdev, min, max, range, distinct, len, mode, freq });

test("people fixture counts text and averages ages", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("people.csv")), [
    text("name", 4, 4, "Ada", 1, 0, 9),
    numeric("age", 4, 36.75, 36, 30, 45, 3, 147, 5.356071321407137, "36", 2, 33, 40.5, 0, 2, 4, 15),
    text("city", 4, 3, "London", 2, 0, 8),
  ]);
});

test("numbers fixture covers even and odd medians and ignores non-numbers", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("numbers.csv")), [
    numeric("even", 4, 2.5, 2.5, 1, 4, 4, 10, 1.118033988749895, "1", 1, 1.5, 3.5, 6, 1, 4, 3),
    numeric("signed", 3, -4 / 3, -1, -5, 2, 3, -4, 2.8674417556808756, "-5", 1, -5, 2, 7, 2, 3, 7),
    numeric("mixed", 10, 19.8, 0.5, -2.5, 100, 10, 99, 40.11807572653504, "+1", 1, -1.25, 50.5, 0, 8, 5, 102.5),
  ]);
});

test("whitespace fixture trims numbers but keeps raw text for distinct", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("whitespace.csv")), [
    numeric("value", 4, 3.25, 1, 1, 10, 4, 13, 3.897114317029974, "1", 1, 1, 5.5, 0, 4, 4, 9),
  ]);
});

test("spaced numbers accept scientific notation and a leading sign", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("spaced-numbers.csv")), [
    numeric("n", 2, 51, 51, 2, 100, 2, 102, 49, " 1e2 ", 1, 2, 100, 0, 5, 2, 98),
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("decimals.csv")), [
    numeric("n", 4, 0.3125, 0.375, -0.5, 1, 4, 1.25, 0.5412658773652742, "-.5", 1, -0.125, 0.75, 0, 3, 4, 1.5),
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("single.csv")), [numeric("n", 1, 7, 7, 7, 7, 1, 7, 0, "7", 1, 7, 7, 0, 1, 1, 0)]);
});

test("empty cells, empty records, and a header-only file contribute nothing", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("empty-cells.csv")), [
    numeric("value", 1, 0, 0, 0, 0, 1, 0, 0, "0", 1, 0, 0, 2, 1, 1, 0),
    empty("empty", 3),
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("empty-records.csv")), [empty("a", 2), empty("b", 2)]);
  assert.deepEqual(analyzeCsv(await readFixture("header-only.csv")), [empty("name", 0), empty("age", 0)]);
});

test("quoted fixtures count text and leave numeric stats empty", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("quoted.csv")), [
    text("name", 2, 2, "Chen, Wei", 1, 0, 9),
    text("note", 2, 2, 'said "hello"', 1, 0, 13),
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("quotes-eof.csv")), [text("a", 1, 1, '"', 1, 0, 1)]);
  assert.deepEqual(analyzeCsv('n\n" 10 "\n"10"\n'), [numeric("n", 2, 10, 10, 10, 10, 2, 20, 0, " 10 ", 1, 10, 10, 0, 4, 2, 0)]);
});

test("blank lines, a BOM, and extreme finite values stay numeric", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("blanks.csv")), [
    numeric("a", 2, 2, 2, 1, 3, 2, 4, 1, "1", 1, 1, 3, 0, 1, 2, 2),
    numeric("b", 2, 3, 3, 2, 4, 2, 6, 1, "2", 1, 2, 4, 0, 1, 2, 2),
  ]);
  assert.deepEqual(analyzeCsv(await readFixture("breaks.csv")), [numeric("value", 2, 2, 2, 1, 3, 2, 4, 1, "1", 1, 1, 3, 0, 1, 2, 2)]);
  assert.deepEqual(analyzeCsv(await readFixture("extremes.csv")), [
    numeric("high", 2, 1e308, 1e308, 1e308, 1e308, 1, null, 0, "1e308", 2, 1e308, 1e308, 0, 5, 2, 0),
    numeric("span", 2, 0, 0, -1e308, 1e308, 2, 0, null, "-1e308", 1, -1e308, 1e308, 0, 6, 2, null),
  ]);
});

test("a multiline header keeps its newline in the column name", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("multiline-header.csv")), [
    text("line\nbreak", 1, 1, "text", 1, 0, 4),
    numeric("value", 1, 1, 1, 1, 1, 1, 1, 0, "1", 1, 1, 1, 0, 1, 1, 0),
  ]);
});

test("signed zero is reported as zero", async () => {
  const [stat] = analyzeCsv(await readFixture("zeros.csv"));
  assert.deepEqual(stat, numeric("n", 2, 0, 0, 0, 0, 2, 0, 0, "-0", 1, 0, 0, 0, 2, 2, 0));
  assert.equal(Object.is(stat?.min, 0), true);
  assert.equal(Object.is(stat?.mean, 0), true);
  assert.equal(Object.is(stat?.median, 0), true);
});

test("reads tab and semicolon separators", async () => {
  assert.deepEqual(analyzeCsv(await readFixture("scores.tsv"), "\t"), [
    text("name", 3, 3, "ann", 1, 0, 3),
    numeric("score", 3, 2, 2, 1, 3, 3, 6, 0.816496580927726, "1", 1, 1, 3, 0, 1, 3, 2),
    text("city", 3, 2, "London", 2, 0, 6),
  ]);
  assert.deepEqual(groupCsv(await readFixture("semicolon.csv"), "name", ";"), [
    {
      group: "widget",
      columns: [
        text("name", 1, 1, "widget", 1, 0, 6),
        text("note", 1, 1, 'say "hello"; there', 1, 0, 18),
        numeric("qty", 1, 2, 2, 2, 2, 1, 2, 0, "2", 1, 2, 2, 0, 1, 1, 0),
      ],
    },
    {
      group: "gizmo",
      columns: [
        text("name", 1, 1, "gizmo", 1, 0, 5),
        text("note", 1, 1, "plain", 1, 0, 5),
        numeric("qty", 1, 4, 4, 4, 4, 1, 4, 0, "4", 1, 4, 4, 0, 1, 1, 0),
      ],
    },
  ]);
});

test("mode keeps the first of a tie and ignores whitespace-only cells", () => {
  assert.deepEqual(analyzeCsv("label\nb\na\nb\na\n"), [text("label", 4, 2, "b", 2, 0, 1)]);
  assert.deepEqual(analyzeCsv("label\n \n\t\nx\n"), [text("label", 1, 1, "x", 1, 2, 1)]);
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
        text("name", 2, 2, "Ada", 1, 0, 9),
        numeric("age", 2, 33, 33, 30, 36, 2, 66, 3, "30", 1, 30, 36, 0, 2, 2, 6),
        text("city", 2, 1, "London", 2, 0, 6),
      ],
    },
    {
      group: "New York",
      columns: [
        text("name", 1, 1, "Grace", 1, 0, 5),
        numeric("age", 1, 45, 45, 45, 45, 1, 45, 0, "45", 1, 45, 45, 0, 2, 1, 0),
        text("city", 1, 1, "New York", 1, 0, 8),
      ],
    },
    {
      group: "Beijing",
      columns: [
        text("name", 1, 1, "Lin", 1, 0, 3),
        numeric("age", 1, 36, 36, 36, 36, 1, 36, 0, "36", 1, 36, 36, 0, 2, 1, 0),
        text("city", 1, 1, "Beijing", 1, 0, 7),
      ],
    },
  ]);
});

test("group labels trim whitespace and keep a blank group", async () => {
  assert.deepEqual(groupCsv(await readFixture("groups.csv"), "team"), [
    {
      group: "red",
      columns: [text("team", 2, 1, "red", 2, 0, 3), numeric("score", 2, 3, 3, 1, 5, 2, 6, 2, "1", 1, 1, 5, 0, 1, 2, 4)],
    },
    {
      group: "blue",
      columns: [text("team", 2, 2, " blue ", 1, 0, 6), numeric("score", 2, 7, 7, 4, 10, 2, 14, 3, "10", 1, 4, 10, 0, 2, 2, 6)],
    },
    {
      group: "",
      columns: [empty("team", 2), numeric("score", 2, 4.5, 4.5, 2, 7, 2, 9, 2.5, "2", 1, 2, 7, 0, 1, 2, 5)],
    },
  ]);
  assert.deepEqual(groupCsv(await readFixture("header-only.csv"), "name"), []);
  assert.throws(() => groupCsv("city,n\nLondon,1\n", "City"), { message: 'Unknown column "City".' });
});

test("rejects a missing header, a blank header, and a duplicate name", async () => {
  for (const name of ["empty.csv", "blank.csv"]) {
    const csv = await readFixture(name);
    assert.throws(() => analyzeCsv(csv), { message: "CSV file must contain a header row." }, name);
  }
  assert.throws(() => analyzeCsv("\uFEFF"), { message: "CSV file must contain a header row." });
  assert.throws(() => analyzeCsv("\uFEFF\n\n"), { message: "CSV file must contain a header row." });

  const emptyHeader = await readFixture("invalid/empty-header.csv");
  assert.throws(() => analyzeCsv(emptyHeader), { message: "Column 2 has an empty header." });
  assert.throws(() => analyzeCsv(",b\n1,2\n"), { message: "Column 1 has an empty header." });
  assert.throws(() => analyzeCsv(" \n1\n"), { message: "Column 1 has an empty header." });

  const duplicate = await readFixture("invalid/duplicate-header.csv");
  assert.throws(() => analyzeCsv(duplicate), { message: 'Duplicate column name: "name".' });
  assert.throws(() => analyzeCsv('"say ""hi""","say ""hi"""\n1,2\n'), {
    message: `Duplicate column name: ${JSON.stringify('say "hi"')}.`,
  });
});

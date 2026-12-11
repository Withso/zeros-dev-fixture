import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import { run } from "../src/cli.ts";

const fixtureDir = join(import.meta.dirname, "fixtures");
const cli = join(import.meta.dirname, "../src/cli.ts");
const exec = promisify(execFile);

const PEOPLE_TABLE = [
  "column  count  nulls  nums  sum   mean  q1  median    q3              stdev  min  max  range  distinct  len    mode  freq",
  "name        4      0     0    -      -   -       -     -                  -    -    -      -         4    9     Ada     1",
  "age         4      0     4  147  36.75  33      36  40.5  5.356071321407137   30   45     15         3    2      36     2",
  "city        4      0     0    -      -   -       -     -                  -    -    -      -         3    8  London     2",
].join("\n");

const samples = [
  "people.csv",
  "numbers.csv",
  "quoted.csv",
  "whitespace.csv",
  "empty-cells.csv",
  "header-only.csv",
  "breaks.csv",
  "extremes.csv",
  "multiline-header.csv",
  "blanks.csv",
  "empty-records.csv",
  "quotes-eof.csv",
  "zeros.csv",
  "spaced-numbers.csv",
  "decimals.csv",
  "single.csv",
];

async function runCli(argv: string[], input?: string) {
  const out: string[] = [];
  const err: string[] = [];
  const status = await run(argv, {
    input,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });
  return { status, out, err };
}

test("prints the people fixture as an aligned table", async () => {
  const file = join(fixtureDir, "people.csv");
  const { status, out, err } = await runCli([file]);
  assert.equal(status, 0);
  assert.deepEqual(err, []);
  assert.equal(out.join("\n"), PEOPLE_TABLE);
  assert.ok(out.every((line) => line.length === out[0]!.length));
});

test("prints medians for the numbers fixture and dashes for an empty column", async () => {
  const numbers = await runCli([join(fixtureDir, "numbers.csv")]);
  assert.equal(numbers.status, 0);
  const table = numbers.out.join("\n");
  assert.match(table, /even\s+4\s+6\s+4\s+10\s+2\.5\s+1\.5\s+2\.5\s+3\.5\s+1\.118033988749895\s+1\s+4\s+3\s+4/);
  assert.match(table, /signed\s+3\s+7\s+3\s+-4\s+-1\.3333333333333333\s+-5\s+-1\s+2\s+2\.8674417556808756\s+-5\s+2\s+7\s+3/);
  assert.match(table, /mixed\s+10\s+0\s+5\s+99\s+19\.8\s+-1\.25\s+0\.5\s+50\.5\s+40\.11807572653504\s+-2\.5\s+100\s+102\.5\s+10/);

  const headerOnly = await runCli([join(fixtureDir, "header-only.csv")]);
  assert.equal(headerOnly.status, 0);
  assert.match(headerOnly.out.join("\n"), /name\s+0\s+0\s+0\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+0/);
  assert.match(headerOnly.out.join("\n"), /age\s+0\s+0\s+0\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+0/);

  const extremes = await runCli([join(fixtureDir, "extremes.csv")]);
  assert.equal(extremes.status, 0);
  assert.match(extremes.out.join("\n"), /high\s+2\s+0\s+2\s+-\s+1e\+308\s+1e\+308\s+1e\+308\s+1e\+308\s+0\s+1e\+308\s+1e\+308\s+0\s+1/);
  assert.match(extremes.out.join("\n"), /span\s+2\s+0\s+2\s+0\s+0\s+-1e\+308\s+0\s+1e\+308\s+-\s+-1e\+308\s+1e\+308\s+-\s+2/);
});

test("reads every sample fixture", async () => {
  for (const name of samples) {
    const { status, out, err } = await runCli([join(fixtureDir, name)]);
    assert.equal(status, 0, `${name}\n${err.join("\n")}`);
    assert.match(
      out[0] ?? "",
      /^column\s+count\s+nulls\s+nums\s+sum\s+mean\s+q1\s+median\s+q3\s+stdev\s+min\s+max\s+range\s+distinct\s+len\s+mode\s+freq$/,
      name,
    );
    assert.ok(out.length >= 2, name);
  }
});

test("keeps a multiline header on one table row", async () => {
  const { status, out, err } = await runCli([join(fixtureDir, "multiline-header.csv")]);
  assert.equal(status, 0, err.join("\n"));
  assert.equal(out.length, 3);
  assert.ok(out[1]?.includes("line\\nbreak"));
  assert.match(out[2] ?? "", /value\s+1\s+0\s+1\s+1\s+1\s+1\s+1\s+1\s+0\s+1\s+1\s+0\s+1/);
});

test("reads stdin and reports parse errors with the file name", async () => {
  const stdin = await runCli(["-"], "n\n1\n3\n");
  assert.equal(stdin.status, 0);
  assert.match(stdin.out.join("\n"), /n\s+2\s+0\s+2\s+4\s+2\s+1\s+2\s+3\s+1\s+1\s+3\s+2\s+2/);

  const bad = await runCli(["-"], 'a,b\n1,"bad');
  assert.equal(bad.status, 1);
  assert.deepEqual(bad.out, []);
  assert.equal(
    bad.err[0],
    'r12-csvstat: "standard input": Invalid CSV at line 2, record 2, field 2: Unclosed quoted field at end of file.',
  );

  const file = join(fixtureDir, "invalid", "short.csv");
  const result = await runCli([file]);
  assert.equal(result.status, 1);
  assert.deepEqual(result.out, []);
  assert.equal(
    result.err[0],
    `r12-csvstat: ${JSON.stringify(file)}: Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.`,
  );
});

test("reports empty and duplicate headers from fixtures", async () => {
  const empty = await runCli([join(fixtureDir, "invalid", "empty-header.csv")]);
  assert.equal(empty.status, 1);
  assert.match(empty.err[0] ?? "", /Column 2 has an empty header/);

  const duplicate = await runCli([join(fixtureDir, "invalid", "duplicate-header.csv")]);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.err[0] ?? "", /Duplicate column name: "name"/);

  const missingHeader = await runCli([join(fixtureDir, "empty.csv")]);
  assert.equal(missingHeader.status, 1);
  assert.match(missingHeader.err[0] ?? "", /must contain a header row/);

  const blank = await runCli([join(fixtureDir, "blank.csv")]);
  assert.equal(blank.status, 1);
  assert.match(blank.err[0] ?? "", /must contain a header row/);
});

test("explains usage and rejects unknown arguments", async () => {
  for (const args of [["--help"], ["-h"], ["--help", "--nope"]]) {
    const { status, out, err } = await runCli(args);
    assert.equal(status, 0);
    assert.match(out[0] ?? "", /Usage: r12-csvstat/);
    assert.match(out[0] ?? "", /count/);
    assert.match(out[0] ?? "", /nulls/);
    assert.match(out[0] ?? "", /nums/);
    assert.match(out[0] ?? "", /sum/);
    assert.match(out[0] ?? "", /mean/);
    assert.match(out[0] ?? "", /median/);
    assert.match(out[0] ?? "", /q1/);
    assert.match(out[0] ?? "", /q3/);
    assert.match(out[0] ?? "", /stdev/);
    assert.match(out[0] ?? "", /min/);
    assert.match(out[0] ?? "", /max/);
    assert.match(out[0] ?? "", /\brange\b/);
    assert.match(out[0] ?? "", /distinct/);
    assert.match(out[0] ?? "", /\blen\b/);
    assert.match(out[0] ?? "", /mode/);
    assert.match(out[0] ?? "", /freq/);
    assert.match(out[0] ?? "", /--json/);
    assert.match(out[0] ?? "", /--columns/);
    assert.match(out[0] ?? "", /--group-by/);
    assert.match(out[0] ?? "", /--delimiter/);
    assert.deepEqual(err, []);
  }

  const people = join(fixtureDir, "people.csv");
  const missing = await runCli([]);
  assert.equal(missing.status, 1);
  assert.match(missing.err[0] ?? "", /expected a CSV file/);
  assert.match(missing.err[0] ?? "", /Usage: r12-csvstat/);

  const unknown = await runCli(["--nope", people]);
  assert.equal(unknown.status, 1);
  assert.match(unknown.err[0] ?? "", /unknown option: --nope/);
  assert.deepEqual(unknown.out, []);

  const extra = await runCli([people, people]);
  assert.equal(extra.status, 1);
  assert.match(extra.err[0] ?? "", new RegExp(`unexpected argument: ${escapeRegExp(people)}`));
});

test("reports a missing file and accepts a path that contains spaces or a newline", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r12-csvstat-"));
  try {
    const missing = join(dir, "missing.csv");
    const gone = await runCli([missing]);
    assert.equal(gone.status, 1);
    assert.deepEqual(gone.out, []);
    assert.match(gone.err[0] ?? "", new RegExp(`ENOENT:.*${escapeRegExp(missing)}`));

    const spaced = join(dir, "sample data.csv");
    await writeFile(spaced, await readFile(join(fixtureDir, "people.csv")));
    const ok = await runCli([spaced]);
    assert.equal(ok.status, 0);
    assert.equal(ok.out.join("\n"), PEOPLE_TABLE);

    const broken = join(dir, "bad\nname.csv");
    await writeFile(broken, "a,b\n1\n");
    const named = await runCli([broken]);
    assert.equal(named.status, 1);
    assert.deepEqual(named.out, []);
    assert.equal(
      named.err[0],
      `r12-csvstat: ${JSON.stringify(broken)}: Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.`,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("prints JSON for a fixture", async () => {
  const people = join(fixtureDir, "people.csv");
  const result = await runCli([people, "--json"]);
  assert.equal(result.status, 0);
  assert.deepEqual(result.err, []);
  assert.deepEqual(JSON.parse(result.out.join("\n")), [
    textColumn("name", 4, 4, "Ada", 1, 9),
    {
      column: "age",
      count: 4,
      nulls: 0,
      nums: 4,
      sum: 147,
      mean: 36.75,
      q1: 33,
      median: 36,
      q3: 40.5,
      stdev: 5.356071321407137,
      min: 30,
      max: 45,
      range: 15,
      distinct: 3,
      len: 2,
      mode: "36",
      freq: 2,
    },
    textColumn("city", 4, 3, "London", 2, 8),
  ]);

  const multiline = await runCli(["--json", join(fixtureDir, "multiline-header.csv")]);
  const columns = JSON.parse(multiline.out.join("\n")) as Array<{ column: string }>;
  assert.equal(columns[0]?.column, "line\nbreak");

  for (const name of samples) {
    const { status, out, err } = await runCli(["--json", join(fixtureDir, name)]);
    assert.equal(status, 0, `${name}\n${err.join("\n")}`);
    const parsed = JSON.parse(out.join("\n")) as Array<{ column: string; median: number | null; distinct: number }>;
    assert.ok(
      parsed.every(
        (column) =>
          "nulls" in column && "nums" in column && "range" in column && "len" in column && "mode" in column,
      ),
      name,
    );
  }
});

test("groups a fixture in text and JSON", async () => {
  const people = join(fixtureDir, "people.csv");
  const text = await runCli(["--group-by", "city", people]);
  assert.equal(text.status, 0);
  assert.deepEqual(text.err, []);
  assert.equal(text.out[0], 'group "London"');
  assert.equal(text.out[5], "");
  assert.equal(text.out[6], 'group "New York"');
  assert.ok(text.out.includes('group "Beijing"'));
  assert.match(text.out.join("\n"), /age\s+2\s+0\s+2\s+66\s+33\s+30\s+33\s+36\s+3\s+30\s+36\s+6\s+2/);

  const equals = await runCli([people, "--group-by=city", "--json"]);
  assert.equal(equals.status, 0);
  const groups = JSON.parse(equals.out.join("\n")) as Array<{
    group: string;
    columns: Array<{ column: string; median: number | null }>;
  }>;
  assert.deepEqual(
    groups.map((group) => [group.group, group.columns.find((column) => column.column === "age")?.median]),
    [
      ["London", 33],
      ["New York", 45],
      ["Beijing", 36],
    ],
  );

  const grouped = await runCli(["--json", "--group-by", "team", join(fixtureDir, "groups.csv")]);
  assert.equal(grouped.status, 0);
  const teams = JSON.parse(grouped.out.join("\n")) as Array<{
    group: string;
    columns: Array<{ column: string; count: number; distinct: number; median: number | null }>;
  }>;
  assert.deepEqual(
    teams.map((group) => [
      group.group,
      group.columns.find((column) => column.column === "team")?.distinct,
      group.columns.find((column) => column.column === "score")?.median,
    ]),
    [
      ["red", 1, 3],
      ["blue", 2, 7],
      ["", 0, 4.5],
    ],
  );

  const labels = await runCli(["--group-by=team", join(fixtureDir, "groups.csv")]);
  assert.deepEqual(
    labels.out.filter((line) => line.startsWith("group ")),
    ['group "red"', 'group "blue"', 'group ""'],
  );
});

test("limits the report to the requested columns", async () => {
  const people = join(fixtureDir, "people.csv");
  const selected = await runCli(["--columns", "age,name", people]);
  assert.equal(selected.status, 0);
  assert.deepEqual(selected.err, []);
  assert.match(selected.out.join("\n"), /age\s+4\s+0\s+4\s+147\s+36\.75\s+33\s+36\s+40\.5\s+5\.356071321407137\s+30\s+45\s+15\s+3/);
  assert.deepEqual(
    selected.out.filter((line) => /^(name|age|city)\s/.test(line)).map((line) => line.split(/\s+/)[0]),
    ["age", "name"],
  );

  const json = await runCli([people, "--columns= age , name ", "--json"]);
  assert.equal(json.status, 0);
  const columns = JSON.parse(json.out.join("\n")) as Array<{ column: string }>;
  assert.deepEqual(
    columns.map((column) => column.column),
    ["age", "name"],
  );

  const repeated = await runCli(["--columns", "city", "--columns", "age,city", "--json", people]);
  assert.deepEqual(
    (JSON.parse(repeated.out.join("\n")) as Array<{ column: string }>).map((column) => column.column),
    ["city", "age"],
  );

  const grouped = await runCli(["--group-by", "city", "--columns", "age", "--json", people]);
  assert.equal(grouped.status, 0);
  const groups = JSON.parse(grouped.out.join("\n")) as Array<{
    group: string;
    columns: Array<{ column: string; median: number }>;
  }>;
  assert.deepEqual(
    groups.map((group) => [group.group, group.columns.map((column) => column.column), group.columns[0]?.median]),
    [
      ["London", ["age"], 33],
      ["New York", ["age"], 45],
      ["Beijing", ["age"], 36],
    ],
  );

  const headerOnly = await runCli(["--columns", "name", join(fixtureDir, "header-only.csv")]);
  assert.equal(headerOnly.status, 0);
  assert.match(headerOnly.out.join("\n"), /name\s+0\s+0\s+0\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+0/);
  assert.equal(headerOnly.out.some((line) => line.startsWith("age")), false);
});

test("rejects a missing, empty, or unknown column selection", async () => {
  const people = join(fixtureDir, "people.csv");
  const missing = await runCli([people, "--columns"]);
  assert.equal(missing.status, 1);
  assert.deepEqual(missing.out, []);
  assert.match(missing.err[0] ?? "", /--columns: missing column/);
  assert.match(missing.err[0] ?? "", /Usage: r12-csvstat/);

  const blank = await runCli(["--columns=", people]);
  assert.equal(blank.status, 1);
  assert.match(blank.err[0] ?? "", /--columns: missing column/);

  const hole = await runCli(["--columns", "age,,name", people]);
  assert.equal(hole.status, 1);
  assert.match(hole.err[0] ?? "", /--columns: empty column name/);

  const unknown = await runCli(["--json", "--columns", "Age", people]);
  assert.equal(unknown.status, 1);
  assert.deepEqual(unknown.out, []);
  assert.match(unknown.err[0] ?? "", /Unknown column "Age"/);

  const grouped = await runCli(["--group-by", "name", "--columns", "missing", join(fixtureDir, "header-only.csv")]);
  assert.equal(grouped.status, 1);
  assert.deepEqual(grouped.out, []);
  assert.match(grouped.err[0] ?? "", /Unknown column "missing"/);
});

test("group-by rejects a missing, repeated, or unknown column", async () => {
  const people = join(fixtureDir, "people.csv");
  const missing = await runCli([people, "--group-by"]);
  assert.equal(missing.status, 1);
  assert.deepEqual(missing.out, []);
  assert.match(missing.err[0] ?? "", /--group-by: missing column/);
  assert.match(missing.err[0] ?? "", /Usage: r12-csvstat/);

  const empty = await runCli(["--group-by=", people]);
  assert.equal(empty.status, 1);
  assert.match(empty.err[0] ?? "", /--group-by: missing column/);

  const twice = await runCli(["--group-by", "city", "--group-by=age", people]);
  assert.equal(twice.status, 1);
  assert.match(twice.err[0] ?? "", /--group-by: specified more than once/);

  const unknown = await runCli(["--json", "--group-by", "City", people]);
  assert.equal(unknown.status, 1);
  assert.deepEqual(unknown.out, []);
  assert.match(unknown.err[0] ?? "", /Unknown column "City"/);

  const headerOnly = await runCli(["--group-by", "name", join(fixtureDir, "header-only.csv")]);
  assert.equal(headerOnly.status, 0);
  assert.deepEqual(headerOnly.out, []);
  const headerJson = await runCli(["--json", "--group-by", "age", join(fixtureDir, "header-only.csv")]);
  assert.deepEqual(headerJson.out, ["[]"]);
});

test("reads a tab-separated fixture and a semicolon file", async () => {
  const scores = join(fixtureDir, "scores.tsv");
  const table = await runCli(["-d", "\\t", scores]);
  assert.equal(table.status, 0);
  assert.deepEqual(table.err, []);
  assert.match(table.out.join("\n"), /score\s+3\s+0\s+3\s+6\s+2\s+1\s+2\s+3\s+0\.816496580927726\s+1\s+3\s+2\s+3/);
  assert.match(table.out.join("\n"), /city\s+3\s+0\s+0\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+-\s+2/);

  const json = await runCli(["--delimiter=\t", "--json", "--columns", "score,name", scores]);
  assert.equal(json.status, 0);
  assert.deepEqual(
    (JSON.parse(json.out.join("\n")) as Array<{ column: string; median: number | null }>).map((column) => [
      column.column,
      column.median,
    ]),
    [
      ["score", 2],
      ["name", null],
    ],
  );

  const semi = join(fixtureDir, "semicolon.csv");
  const grouped = await runCli(["--group-by", "name", "-d;", "--json", semi]);
  assert.equal(grouped.status, 0);
  const groups = JSON.parse(grouped.out.join("\n")) as Array<{
    group: string;
    columns: Array<{ column: string; median: number | null }>;
  }>;
  assert.deepEqual(
    groups.map((group) => [group.group, group.columns.find((column) => column.column === "qty")?.median]),
    [
      ["widget", 2],
      ["gizmo", 4],
    ],
  );

  const plain = await runCli(["--json", "-"], "a;b\n1;2\n");
  assert.equal(plain.status, 0);
  assert.deepEqual(
    (JSON.parse(plain.out.join("\n")) as Array<{ column: string; count: number }>).map((column) => [
      column.column,
      column.count,
    ]),
    [["a;b", 1]],
  );
  const split = await runCli(["-d", ";", "--json", "-"], "a;b\n1;2\n");
  assert.equal(split.status, 0);
  assert.deepEqual(
    (JSON.parse(split.out.join("\n")) as Array<{ column: string; max: number | null }>).map((column) => [
      column.column,
      column.max,
    ]),
    [
      ["a", 1],
      ["b", 2],
    ],
  );
});

test("rejects a missing, invalid, or repeated delimiter", async () => {
  const scores = join(fixtureDir, "scores.tsv");
  const missing = await runCli([scores, "-d"]);
  assert.equal(missing.status, 1);
  assert.deepEqual(missing.out, []);
  assert.match(missing.err[0] ?? "", /-d: missing delimiter/);
  assert.match(missing.err[0] ?? "", /Usage: r12-csvstat/);

  const empty = await runCli(["--delimiter=", scores]);
  assert.equal(empty.status, 1);
  assert.match(empty.err[0] ?? "", /--delimiter: missing delimiter/);

  const wide = await runCli(["-d", ";;", scores]);
  assert.equal(wide.status, 1);
  assert.match(wide.err[0] ?? "", /-d: invalid delimiter ;;/);

  const quote = await runCli(["--delimiter", '"', scores]);
  assert.equal(quote.status, 1);
  assert.ok((quote.err[0] ?? "").includes('--delimiter: invalid delimiter "'));

  const twice = await runCli(["-d", ",", "--delimiter=;", scores]);
  assert.equal(twice.status, 1);
  assert.match(twice.err[0] ?? "", /--delimiter: specified more than once/);
});

test("runs as a script over a fixture and over stdin", async () => {
  const file = join(fixtureDir, "people.csv");
  const printed = await exec(process.execPath, [cli, file], { encoding: "utf8" });
  assert.equal(printed.stderr, "");
  assert.equal(printed.stdout, `${PEOPLE_TABLE}\n`);

  const stdin = await runScript(["-"], "n\n1\n2\n3\n4\n");
  assert.equal(stdin.code, 0);
  assert.equal(stdin.stderr, "");
  assert.match(stdin.stdout, /2\.5/);
  assert.match(stdin.stdout, /median/);

  const help = await exec(process.execPath, [cli, "-h"], { encoding: "utf8" });
  assert.equal(help.stderr, "");
  assert.match(help.stdout, /Usage: r12-csvstat/);

  const json = await exec(process.execPath, [cli, "--json", file], { encoding: "utf8" });
  assert.equal(json.stderr, "");
  const columns = JSON.parse(json.stdout) as Array<{ column: string; median: number | null }>;
  assert.equal(columns.find((column) => column.column === "age")?.median, 36);

  const grouped = await exec(process.execPath, [cli, file, "--group-by", "city"], { encoding: "utf8" });
  assert.equal(grouped.stderr, "");
  assert.match(grouped.stdout, /^group "London"\n/);
  assert.match(grouped.stdout, /group "Beijing"\n/);

  const tsv = await exec(process.execPath, [cli, "-d", "\\t", "--json", join(fixtureDir, "scores.tsv")], {
    encoding: "utf8",
  });
  assert.equal(tsv.stderr, "");
  assert.equal(
    (JSON.parse(tsv.stdout) as Array<{ column: string; median: number | null }>).find((column) => column.column === "score")
      ?.median,
    2,
  );

  const selected = await exec(process.execPath, [cli, "--columns", "age,name", "--json", file], { encoding: "utf8" });
  assert.equal(selected.stderr, "");
  assert.deepEqual(
    (JSON.parse(selected.stdout) as Array<{ column: string }>).map((column) => column.column),
    ["age", "name"],
  );

  let failed = false;
  try {
    await exec(process.execPath, [cli, join(fixtureDir, "invalid", "short.csv")], { encoding: "utf8" });
  } catch (error) {
    failed = true;
    const thrown = error as { code?: unknown; stdout?: unknown; stderr?: unknown };
    assert.equal(thrown.code, 1);
    assert.equal(thrown.stdout, "");
    assert.match(String(thrown.stderr), /Expected 2 columns from the header, found 1/);
  }
  assert.equal(failed, true);
});

function textColumn(column: string, count: number, distinct: number, mode: string, freq: number, len: number) {
  return {
    column,
    count,
    nulls: 0,
    nums: 0,
    sum: null,
    mean: null,
    q1: null,
    median: null,
    q3: null,
    stdev: null,
    min: null,
    max: null,
    range: null,
    distinct,
    len,
    mode,
    freq,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function runScript(args: string[], input = ""): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

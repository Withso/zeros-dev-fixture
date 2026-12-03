import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { invalidCsvCases } from "./parser-cases.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const sample = fileURLToPath(new URL("../../samples/people.csv", import.meta.url));
const expected = JSON.parse(readFileSync(new URL("../../samples/people.stats.json", import.meta.url), "utf8"));

function run(...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  assert.ifError(result.error);
  return result;
}

test("CLI prints the sample's expected statistics as JSON", () => {
  const result = run("--json", sample);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), expected);
});

test("CLI prints a readable table by default", () => {
  const result = run(sample);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(result.stdout.trim().split("\n").map((line) => line.trim().split(/\s+/)), [
    ["column", "count", "min", "max", "mean", "distinct"],
    ["name", "6", "-", "-", "-", "6"],
    ["team", "6", "-", "-", "-", "3"],
    ["age", "5", "25", "40", "30", "3"],
    ["score", "5", "79", "92", "88", "3"],
  ]);
});

test("CLI filters JSON columns in the requested order", () => {
  const result = run("--json", "--columns", "score,age", sample);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), [expected[3], expected[2]]);
});

test("CLI filters table output and accepts options after the filename", () => {
  const result = run(sample, "--columns", "age,score");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(result.stdout.trim().split("\n").map((line) => line.trim().split(/\s+/)), [
    ["column", "count", "min", "max", "mean", "distinct"],
    ["age", "5", "25", "40", "30", "3"],
    ["score", "5", "79", "92", "88", "3"],
  ]);
});

test("CLI supports equals syntax, surrounding spaces, and a single selected column", () => {
  const result = run(sample, "--columns= age ", "--json");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [expected[2]]);
});

test("CLI combines repeated column filters and removes duplicates", () => {
  const result = run("--columns", "age,age", sample, "--columns", "team,age", "--json");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [expected[2], expected[1]]);
});

test("CLI rejects unknown column names without emitting partial output", () => {
  for (const flags of [[], ["--json"]]) {
    const result = run(...flags, "--columns", "age,missing", sample);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^csvstat: Unknown column "missing"\./);
  }
});

test("CLI matches column names case-sensitively", () => {
  const result = run("--columns", "Age", sample);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Unknown column "Age"/);
});

test("CLI rejects empty entries in a column filter", () => {
  for (const list of ["", " ", "age,", ",age", "age,,score"]) {
    const result = run("--columns", list, sample);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /--columns requires a comma-separated list of nonempty column names/);
  }
});

test("CLI rejects a missing column filter value", () => {
  for (const args of [[sample, "--columns"], ["--columns", "--json", sample]]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /--columns/);
    assert.match(result.stderr, /Usage: csvstat/);
  }
});

test("CLI accepts file paths containing spaces", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "csvstat-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "sample data.csv");
  writeFileSync(path, readFileSync(sample));
  const result = run("--json", path);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), expected);
});

test("CLI explains usage when requested", () => {
  for (const flag of ["--help", "-h"]) {
    const result = run(flag);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^Usage: csvstat /);
    assert.match(result.stdout, /--json/);
    assert.match(result.stdout, /--columns/);
    assert.equal(result.stderr, "");
  }
});

test("CLI rejects missing, extra, and unknown arguments", () => {
  for (const args of [[], [sample, sample], ["--unknown"]]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Usage: csvstat /);
  }
});

test("CLI reports a missing file without emitting statistics", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "csvstat-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const result = run(join(directory, "missing.csv"));
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^csvstat: .*ENOENT/);
});

for (const { name, csv, diagnostic } of invalidCsvCases) {
  test(`CLI diagnoses ${name} in table and filtered JSON modes`, (context) => {
    const directory = mkdtempSync(join(tmpdir(), "csvstat-"));
    context.after(() => rmSync(directory, { recursive: true, force: true }));
    const path = join(directory, "invalid.csv");
    writeFileSync(path, csv);
    for (const flags of [[], ["--json", "--columns", "a"]]) {
      const result = run(...flags, path);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.equal(result.stderr, `csvstat: ${JSON.stringify(path)}: ${diagnostic}\n`);
    }
  });
}

test("CLI escapes filenames in CSV diagnostics", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "csvstat-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "bad\nname.csv");
  writeFileSync(path, "a,b\n1\n");
  const result = run(path);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, `csvstat: ${JSON.stringify(path)}: Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.\n`);
});

test("CLI keeps multiline headers on one line in table output", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "csvstat-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "multiline.csv");
  writeFileSync(path, '"line\nbreak",value\ntext,1\n');
  const result = run(path);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim().split("\n").length, 3);
  assert.ok(result.stdout.includes("line\\nbreak"));
});

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";

let dir: string;
let out: string[];
let err: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "wu-head-"));
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const runHead = (argv: string[], input?: string) =>
  run(argv, {
    input,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  });

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function writeSample(name: string, text: string): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, text);
  return path;
}

test("prints the first N lines", async () => {
  const file = await writeSample("sample.txt", "one\ntwo\nthree\nfour\n");
  assert.equal(await runHead(["-n", "2", file]), 0);
  assert.deepEqual(out, ["one", "two"]);
  assert.deepEqual(err, []);

  out = [];
  assert.equal(await runHead(["-n3", file]), 0);
  assert.deepEqual(out, ["one", "two", "three"]);

  out = [];
  assert.equal(await runHead([file, "--lines=1"]), 0);
  assert.deepEqual(out, ["one"]);
});

test("prints the last N lines with --tail", async () => {
  const file = await writeSample("sample.txt", "one\ntwo\nthree\nfour\n");
  assert.equal(await runHead(["--tail", "-n", "2", file]), 0);
  assert.deepEqual(out, ["three", "four"]);

  out = [];
  assert.equal(await runHead([file, "--tail", "--lines", "1"]), 0);
  assert.deepEqual(out, ["four"]);
  assert.deepEqual(err, []);
});

test("defaults to 10 lines from the start or the end", async () => {
  const lines = Array.from({ length: 15 }, (_, i) => `line-${i + 1}`);
  const file = await writeSample("long.txt", lines.join("\n") + "\n");

  assert.equal(await runHead([file]), 0);
  assert.deepEqual(out, lines.slice(0, 10));

  out = [];
  assert.equal(await runHead(["--tail", file]), 0);
  assert.deepEqual(out, lines.slice(5));
});

test("prints the whole file when N is larger, and nothing when N is 0", async () => {
  const file = await writeSample("short.txt", "a\nb\nc\n");
  assert.equal(await runHead(["-n", "50", file]), 0);
  assert.deepEqual(out, ["a", "b", "c"]);

  out = [];
  assert.equal(await runHead(["--tail", "-n", "50", file]), 0);
  assert.deepEqual(out, ["a", "b", "c"]);

  out = [];
  assert.equal(await runHead(["--tail", "-n", "0", file]), 0);
  assert.deepEqual(out, []);
});

test("keeps blank lines and accepts a file that does not end in a newline", async () => {
  const file = await writeSample("blanks.txt", "alpha\n\nbeta");
  assert.equal(await runHead(["-n", "3", file]), 0);
  assert.deepEqual(out, ["alpha", "", "beta"]);

  out = [];
  assert.equal(await runHead(["--tail", "-n", "2", file]), 0);
  assert.deepEqual(out, ["", "beta"]);

  const crlf = await writeSample("crlf.txt", "a\r\nb\r\nc\r\n");
  out = [];
  assert.equal(await runHead(["-n", "2", crlf]), 0);
  assert.deepEqual(out, ["a", "b"]);
});

test("reads stdin when the file is omitted or is -", async () => {
  const input = "x\ny\nz\n";
  assert.equal(await runHead(["-n", "1"], input), 0);
  assert.deepEqual(out, ["x"]);

  out = [];
  assert.equal(await runHead(["-", "--tail", "--lines=2"], input), 0);
  assert.deepEqual(out, ["y", "z"]);

  const file = await writeSample("real.txt", "from-file\n");
  out = [];
  assert.equal(await runHead(["-n", "1", file], "from-stdin\n"), 0);
  assert.deepEqual(out, ["from-file"]);
});

test("rejects a missing file, a bad count, and unknown arguments", async () => {
  const missing = join(dir, "missing.txt");
  assert.equal(await runHead([missing]), 1);
  assert.match(err[0], new RegExp(`ENOENT:.*${escapeRegExp(missing)}`));

  err = [];
  assert.equal(await runHead(["-n"]), 1);
  assert.match(err[0], /^-n: missing count/);

  err = [];
  assert.equal(await runHead(["-n", "abc", missing]), 1);
  assert.match(err[0], /^-n: invalid count abc/);

  err = [];
  assert.equal(await runHead(["--lines", "-3"]), 1);
  assert.match(err[0], /^--lines: invalid count -3/);

  err = [];
  assert.equal(await runHead(["--nope"]), 1);
  assert.match(err[0], /^unknown option: --nope/);

  err = [];
  const file = await writeSample("one.txt", "only\n");
  assert.equal(await runHead([file, file]), 1);
  assert.match(err[0], new RegExp(`unexpected argument: ${escapeRegExp(file)}`));

  out = [];
  err = [];
  assert.equal(await runHead(["--help", "--nope"]), 0);
  assert.match(out[0], /Usage: wu-head/);
  assert.deepEqual(err, []);
});

test("numbers the first lines from 1", async () => {
  const file = await writeSample("sample.txt", "one\ntwo\nthree\n");
  assert.equal(await runHead(["-N", "-n", "2", file]), 0);
  assert.deepEqual(out, ["1\tone", "2\ttwo"]);
  assert.deepEqual(err, []);
});

test("numbers tail lines with their original positions", async () => {
  const file = await writeSample("sample.txt", "one\n\nthree\nfour\n");
  assert.equal(await runHead(["--number", "--tail", "-n", "3", file]), 0);
  assert.deepEqual(out, ["2\t", "3\tthree", "4\tfour"]);
  assert.deepEqual(err, []);
});

test("numbers stdin and script output", async () => {
  assert.equal(await runHead(["--number", "-n", "2"], "a\nb\nc\n"), 0);
  assert.deepEqual(out, ["1\ta", "2\tb"]);

  out = [];
  assert.equal(await runHead(["-N", "-n", "0"], "a\nb\n"), 0);
  assert.deepEqual(out, []);

  const file = await writeSample("notes.txt", "l1\nl2\nl3\n");
  const cli = join(import.meta.dirname, "../src/cli.ts");
  const { stdout, stderr } = await promisify(execFile)(process.execPath, [
    cli,
    "-N",
    "--tail",
    "-n",
    "1",
    file,
  ]);
  assert.equal(stdout, "3\tl3\n");
  assert.equal(stderr, "");
});

test("prints a filename header before the first lines", async () => {
  const file = await writeSample("sample.txt", "one\ntwo\nthree\n");
  assert.equal(await runHead(["-v", "-n", "2", file]), 0);
  assert.deepEqual(out, [`==> ${file} <==`, "one", "two"]);
  assert.deepEqual(err, []);
});

test("prints the header before numbered tail lines", async () => {
  const file = await writeSample("sample.txt", "one\ntwo\nthree\nfour\n");
  assert.equal(await runHead(["--verbose", "--tail", "-N", "-n", "2", file]), 0);
  assert.deepEqual(out, [`==> ${file} <==`, "3\tthree", "4\tfour"]);
  assert.deepEqual(err, []);
});

test("names standard input and still prints a header when nothing is selected", async () => {
  assert.equal(await runHead(["-v", "-n", "1"], "a\nb\n"), 0);
  assert.deepEqual(out, ["==> standard input <==", "a"]);

  out = [];
  assert.equal(await runHead(["--verbose", "-n", "0"], ""), 0);
  assert.deepEqual(out, ["==> standard input <=="]);

  const file = await writeSample("notes.txt", "l1\nl2\n");
  const cli = join(import.meta.dirname, "../src/cli.ts");
  const { stdout, stderr } = await promisify(execFile)(process.execPath, [cli, "-v", "-n", "1", file]);
  assert.equal(stdout, `==> ${file} <==\nl1\n`);
  assert.equal(stderr, "");
});

test("runs as a script", async () => {
  const file = await writeSample("notes.txt", "l1\nl2\nl3\nl4\nl5\n");
  const cli = join(import.meta.dirname, "../src/cli.ts");
  const exec = promisify(execFile);

  const first = await exec(process.execPath, [cli, "-n", "2", file]);
  assert.equal(first.stdout, "l1\nl2\n");

  const last = await exec(process.execPath, [cli, "--tail", "--lines=2", file]);
  assert.equal(last.stdout, "l4\nl5\n");

  const none = await exec(process.execPath, [cli, "-n", "0", file]);
  assert.equal(none.stdout, "");

  const help = await exec(process.execPath, [cli, "-h"]);
  assert.match(help.stdout, /Usage: wu-head/);
  assert.equal(help.stderr, "");
});

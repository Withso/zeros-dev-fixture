import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseFileOption, run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { tempFile } from "../tests/helpers.ts";

function assertUsage(file: string, args: string[], pattern: RegExp): void {
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const result = run(args, file);
  assert.equal(result.code, 2, args.join(" "));
  assert.equal(result.stdout, "");
  assert.match(result.stderr, pattern);
  assert.match(result.stderr, /^Error: /);
  assert.match(result.stderr, /Usage: todo7/);
  if (before === null) assert.equal(existsSync(file), false);
  else assert.equal(readFileSync(file, "utf8"), before);
}

test("blank or whitespace-only task text is a usage error", () => {
  const file = tempFile();
  for (const args of [["add"], ["add", ""], ["add", "   "], ["add", " ", "\t"], ["add", "--tag", "work"]]) {
    assertUsage(file, args, /add requires some text; task text cannot be blank or whitespace-only/);
  }
});

test("control characters and overlong task text are usage errors", () => {
  const file = tempFile();
  assert.equal(run(["add", "keep"], file).code, 0);
  assertUsage(file, ["add", "hello\tworld"], /task text cannot contain control characters/);
  assertUsage(file, ["add", "del\u007f"], /task text cannot contain control characters/);
  assertUsage(file, ["add", "nul\u0000x"], /task text cannot contain control characters/);
  assertUsage(file, ["add", "y".repeat(501)], /task text is 501 characters; the maximum is 500/);
});

test("tags with the wrong shape are usage errors", () => {
  const file = tempFile();
  const cases: Array<[string[], RegExp]> = [
    [["add", "x", "--tag", "has space"], /invalid tag "has space": tags must start with an ASCII letter/],
    [["add", "x", "--tag", "-nope"], /invalid tag "-nope"/],
    [["add", "x", "--tag", "_nope"], /invalid tag "_nope"/],
    [["add", "x", "--tag=work!"], /invalid tag "work!"/],
    [["list", "--tag", "café"], /invalid tag "café"/],
    [["list", "--tag", "bad tag"], /invalid tag "bad tag"/],
  ];
  for (const [args, pattern] of cases) assertUsage(file, args, pattern);
});

test("empty, control, and overlong tags are usage errors", () => {
  const file = tempFile();
  assertUsage(file, ["add", "x", "--tag", "work,"], /invalid tag in "work,": tags must not be empty/);
  assertUsage(file, ["list", "--tag", " , "], /invalid tag in " , ": tags must not be empty/);
  assertUsage(file, ["add", "x", "--tag", "work\nhome"], /invalid tag: tags cannot contain control characters/);
  assertUsage(
    file,
    ["add", "x", "--tag", "b".repeat(41)],
    /invalid tag "b{41}": tags must be at most 40 characters/,
  );
});

test("a ninth unique tag is a usage error", () => {
  const file = tempFile();
  const eight = ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"];
  assert.equal(run(["add", "eight", "--tag", eight.join(",")], file).code, 0);
  assert.deepEqual(load(file).todos[0].tags, eight);
  assertUsage(
    file,
    ["add", "nine", "--tag", [...eight, "t9"].join(",")],
    /^Error: too many tags: a todo can have at most 8/,
  );
  assertUsage(
    file,
    ["add", "nine", ...[...eight, "t9"].flatMap((tag) => ["--tag", tag])],
    /^Error: too many tags: a todo can have at most 8/,
  );
});

test("impossible and misshapen due dates are usage errors", () => {
  const file = tempFile();
  assert.equal(run(["add", "keep", "--due", "2024-02-29"], file).code, 0);
  const cases: Array<[string[], RegExp]> = [
    [["add", "x", "--due", "2026-02-29"], /--due is not a real calendar date: "2026-02-29"/],
    [["add", "x", "--due=2026-02-31"], /--due is not a real calendar date: "2026-02-31"/],
    [["add", "x", "--due", "2026-2-29"], /--due must be YYYY-MM-DD with no extra characters; got "2026-2-29"/],
    [["list", "--due-before", "02-29-2024"], /--due-before must be YYYY-MM-DD with no extra characters; got "02-29-2024"/],
    [["list", "--due-after", "2026-12-01 "], /--due-after must be YYYY-MM-DD with no extra characters; got "2026-12-01 "/],
    [["list", "--due-on", "0001-01-01"], /--due-on is not a real calendar date: "0001-01-01"/],
    [["list", "--due-on", "2026-13-01"], /--due-on is not a real calendar date: "2026-13-01"/],
  ];
  for (const [args, pattern] of cases) assertUsage(file, args, pattern);
});

test("missing option values are usage errors", () => {
  const file = tempFile();
  assert.equal(run(["add", "keep"], file).code, 0);
  const cases: Array<[string[], RegExp]> = [
    [["add", "x", "--due="], /^Error: --due requires a value/],
    [["add", "x", "--due"], /^Error: --due requires a value/],
    [["add", "x", "--tag="], /^Error: --tag requires a value/],
    [["add", "x", "--tag", "--due", "2026-12-01"], /^Error: --tag requires a value/],
    [["list", "--due-before"], /^Error: --due-before requires a value/],
    [["list", "--due-on="], /^Error: --due-on requires a value/],
  ];
  for (const [args, pattern] of cases) assertUsage(file, args, pattern);
});

test("ids with the wrong form are usage errors", () => {
  const file = tempFile();
  assert.equal(run(["add", "keep"], file).code, 0);
  const cases: Array<[string[], RegExp]> = [
    [["done"], /done requires a positive integer id/],
    [["remove"], /remove requires a positive integer id/],
    [["done", "0"], /done id must be a positive integer; got "0"/],
    [["remove", "01"], /remove id must not have leading zeros; got "01"/],
    [["done", "00"], /done id must not have leading zeros; got "00"/],
    [["remove", "-3"], /remove id must be a positive integer; got "-3"/],
    [["done", "+2"], /done id must be a positive integer; got "\+2"/],
    [["remove", "1.5"], /remove id must be a positive integer; got "1\.5"/],
    [["done", "1", "2"], /done takes one id, but got 2 arguments/],
    [["remove", "9007199254740992"], /remove id is too large; got "9007199254740992"/],
  ];
  for (const [args, pattern] of cases) assertUsage(file, args, pattern);
});

test("repeated flags, valued booleans, and unknown options are usage errors", () => {
  const file = tempFile();
  assert.equal(run(["add", "keep", "--tag", "work"], file).code, 0);
  const cases: Array<[string[], RegExp]> = [
    [["list", "--pending=true"], /--pending does not take a value/],
    [["list", "--overdue", "--overdue"], /--overdue was given more than once/],
    [["list", "--all", "--all"], /--all was given more than once/],
    [["list", "--all", "--pending"], /choose only one of --all, --pending, or --done/],
    [["list", "--done", "--pending"], /choose only one of --all, --pending, or --done/],
    [["add", "-t", "work", "hello"], /unknown option "-t"/],
    [["done", "--force", "1"], /unknown option "--force"/],
    [["list", "--help"], /unknown option "--help"/],
    [["add", "another", "--due", "2026-12-01", "--due", "2026-12-02"], /--due was given more than once/],
  ];
  for (const [args, pattern] of cases) assertUsage(file, args, pattern);
});

test("unknown commands and list positionals are usage errors", () => {
  const file = tempFile();
  assert.equal(run(["add", "keep"], file).code, 0);
  assertUsage(file, ["frobnicate"], /unknown command "frobnicate"/);
  assertUsage(file, ["list", "work"], /list does not take positional arguments/);
  assertUsage(file, ["list", "--", "--overdue"], /list does not take positional arguments/);
});

test("invalid arguments are reported before a corrupt store is read", () => {
  const file = tempFile();
  writeFileSync(file, "{not json");
  const cases: Array<[string[], RegExp]> = [
    [["add", "ok", "--tag", "bad tag"], /invalid tag "bad tag"/],
    [["list", "--due-on", "2026-02-31"], /--due-on is not a real calendar date: "2026-02-31"/],
    [["done", "01"], /done id must not have leading zeros; got "01"/],
    [["remove", "-2"], /remove id must be a positive integer; got "-2"/],
  ];
  for (const [args, pattern] of cases) assertUsage(file, args, pattern);
  const corrupt = run(["done", "1"], file);
  assert.equal(corrupt.code, 1);
  assert.equal(corrupt.stdout, "");
  assert.match(corrupt.stderr, /Could not parse/);
  assert.doesNotMatch(corrupt.stderr, /Usage: todo7/);
  assert.equal(readFileSync(file, "utf8"), "{not json");
});

test("help arguments and bad file options are usage errors", () => {
  const file = tempFile();
  assertUsage(file, ["help", "add"], /^Error: help does not take arguments/);
  assertUsage(file, ["-h", "now"], /^Error: help does not take arguments/);
  assertUsage(file, ["--help", "extra"], /^Error: help does not take arguments/);
  assert.match(run(["--help"], file).stdout, /Usage: todo7/);
  assert.equal(run([], file).code, 0);
  assert.equal(existsSync(file), false);

  assert.throws(() => parseFileOption(["--file"]), /--file requires a path/);
  assert.throws(() => parseFileOption(["--file="]), /--file requires a path/);
  assert.throws(() => parseFileOption(["--file", "--todos.json"]), /--file requires a path/);

  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  for (const args of [["--file"], ["--file="], ["--file", "--todos.json", "list"]]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Error: --file requires a path/);
    assert.match(result.stderr, /Usage: todo7/);
  }
});

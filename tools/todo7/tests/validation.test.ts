import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE, run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { tempFile } from "./helpers.ts";

test("due dates must be real YYYY-MM-DD calendar dates", () => {
  const file = tempFile();
  const impossible = run(["add", "leap", "--due", "2026-02-29"], file);
  assert.equal(impossible.code, 2);
  assert.match(impossible.stderr, /^Error: --due is not a real calendar date: "2026-02-29"/);
  const shape = run(["add", "leap", "--due", "2026-2-29"], file);
  assert.equal(shape.code, 2);
  assert.match(shape.stderr, /--due must be YYYY-MM-DD with no extra characters; got "2026-2-29"/);
  assert.doesNotMatch(shape.stderr, /not a real calendar date/);
  assert.equal(existsSync(file), false);

  assert.equal(run(["add", "leap", "--due", "2024-02-29"], file).code, 0);
  assert.equal(load(file).todos[0].due, "2024-02-29");
  const before = readFileSync(file, "utf8");
  const month = run(["list", "--due-before", "02-29-2024"], file);
  assert.equal(month.code, 2);
  assert.match(month.stderr, /--due-before must be YYYY-MM-DD with no extra characters; got "02-29-2024"/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("empty and padded due values are rejected", () => {
  const file = tempFile();
  run(["add", "keep"], file);
  const before = load(file);
  const empty = run(["add", "x", "--due="], file);
  assert.equal(empty.code, 2);
  assert.match(empty.stderr, /^Error: --due requires a value/);
  const missing = run(["add", "x", "--due"], file);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /^Error: --due requires a value/);
  const padded = run(["add", "x", "--due", " 2026-12-01"], file);
  assert.equal(padded.code, 2);
  assert.match(padded.stderr, /--due must be YYYY-MM-DD with no extra characters; got " 2026-12-01"/);
  const trailing = run(["list", "--due-on", "2026-12-01 "], file);
  assert.equal(trailing.code, 2);
  assert.match(trailing.stderr, /--due-on must be YYYY-MM-DD with no extra characters; got "2026-12-01 "/);
  const flagged = run(["add", "x", "--tag", "--due", "2026-12-01"], file);
  assert.equal(flagged.code, 2);
  assert.match(flagged.stderr, /^Error: --tag requires a value/);
  assert.deepEqual(load(file), before);
});

test("invalid tags explain emptiness, characters, and length", () => {
  const file = tempFile();
  const cases: Array<[string[], RegExp]> = [
    [["add", "x", "--tag", "has space"], /invalid tag "has space": tags must start with an ASCII letter/],
    [["add", "x", "--tag", "-nope"], /invalid tag "-nope"/],
    [["add", "x", "--tag", "_nope"], /invalid tag "_nope"/],
    [["add", "x", "--tag", "work!"], /invalid tag "work!"/],
    [["add", "x", "--tag", "café"], /invalid tag "café"/],
    [["add", "x", "--tag", "work,"], /invalid tag in "work,": tags must not be empty/],
    [["add", "x", "--tag", "work\nhome"], /invalid tag: tags cannot contain control characters/],
    [["list", "--tag", "bad tag"], /invalid tag "bad tag"/],
  ];
  for (const [args, pattern] of cases) {
    const res = run(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.match(res.stderr, pattern);
    assert.match(res.stderr, /Usage: todo7/);
    assert.equal(existsSync(file), false);
  }

  const tag = "a".repeat(40);
  assert.equal(run(["add", "boundary", "--tag", tag], file).code, 0);
  assert.deepEqual(load(file).todos[0].tags, [tag]);
  const before = load(file);
  const longer = run(["add", "nope", "--tag", "b".repeat(41)], file);
  assert.equal(longer.code, 2);
  assert.match(longer.stderr, /invalid tag "b{41}": tags must be at most 40 characters/);
  assert.deepEqual(load(file), before);
});

test("a todo accepts eight tags and rejects a ninth", () => {
  const file = tempFile();
  const eight = ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"];
  const added = run(["add", "eight", "--tag", eight.join(",")], file);
  assert.equal(added.code, 0, added.stderr);
  assert.deepEqual(load(file).todos[0].tags, eight);

  const dupes = run(["add", "dupes", "--tag", "Work,work,WORK"], file);
  assert.equal(dupes.code, 0, dupes.stderr);
  assert.deepEqual(load(file).todos[1].tags, ["Work"]);

  const before = load(file);
  const ninth = run(["add", "nine", "--tag", [...eight, "t9"].join(",")], file);
  assert.equal(ninth.code, 2);
  assert.match(ninth.stderr, /^Error: too many tags: a todo can have at most 8/);
  assert.deepEqual(load(file), before);
});

test("task text longer than 500 characters is rejected", () => {
  const file = tempFile();
  const max = "a".repeat(500);
  assert.equal(run(["add", max], file).code, 0);
  assert.equal(load(file).todos[0].text, max);
  const padded = ` ${"b".repeat(500)} `;
  assert.equal(run(["add", padded], file).code, 0);
  assert.equal(load(file).todos[1].text.length, 500);

  const before = load(file);
  const tooLong = run(["add", "c".repeat(501)], file);
  assert.equal(tooLong.code, 2);
  assert.match(tooLong.stderr, /^Error: task text is 501 characters; the maximum is 500/);
  assert.deepEqual(load(file), before);
});

test("ids must be positive integers without leading zeros or overflow", () => {
  const file = tempFile();
  run(["add", "keep"], file);
  const before = load(file);
  const cases: Array<[string[], RegExp]> = [
    [["done"], /done requires a positive integer id/],
    [["done", "0"], /done id must be a positive integer; got "0"/],
    [["remove", "01"], /remove id must not have leading zeros; got "01"/],
    [["done", "-3"], /done id must be a positive integer; got "-3"/],
    [["remove", "+2"], /remove id must be a positive integer; got "\+2"/],
    [["done", "1.5"], /done id must be a positive integer; got "1\.5"/],
    [["remove", "1", "2"], /remove takes one id, but got 2 arguments/],
    [["done", "9007199254740992"], /done id is too large; got "9007199254740992"/],
  ];
  for (const [args, pattern] of cases) {
    const res = run(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.match(res.stderr, pattern);
    assert.deepEqual(load(file), before);
  }
});

test("flags reject values, repeats, and unknown short options", () => {
  const file = tempFile();
  run(["add", "keep", "--tag", "work"], file);
  const before = load(file);
  const cases: Array<[string[], RegExp]> = [
    [["list", "--pending=true"], /--pending does not take a value/],
    [["list", "--overdue", "--overdue"], /--overdue was given more than once/],
    [["list", "--all", "--pending"], /choose only one of --all, --pending, or --done/],
    [["add", "-t", "work", "hello"], /unknown option "-t"/],
    [["done", "--force", "1"], /unknown option "--force"/],
    [["add", "another", "--due", "2026-12-01", "--due", "2026-12-02"], /--due was given more than once/],
  ];
  for (const [args, pattern] of cases) {
    const res = run(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.match(res.stderr, pattern);
    assert.match(res.stderr, /Usage: todo7/);
    assert.deepEqual(load(file), before);
  }
});

test("a directory path is rejected as a store", () => {
  const dir = tempFile("as-dir");
  mkdirSync(dir);
  for (const args of [["list"], ["add", "nope"], ["done", "1"], ["remove", "1"]]) {
    const res = run(args, dir);
    assert.equal(res.code, 1, args.join(" "));
    assert.match(res.stderr, /^Error: Cannot use .* the path is a directory, not a todo file\.$/);
    assert.doesNotMatch(res.stderr, /Usage: todo7/);
  }
  assert.equal(existsSync(dir), true);
});

test("invalid input is reported before a corrupt store is read", () => {
  const file = tempFile();
  writeFileSync(file, "{not json");
  const cases: Array<[string[], RegExp]> = [
    [["add", "ok", "--tag", "bad tag"], /invalid tag "bad tag"/],
    [["list", "--due-on", "2026-02-31"], /--due-on is not a real calendar date: "2026-02-31"/],
    [["done", "01"], /done id must not have leading zeros; got "01"/],
    [["remove", "-2"], /remove id must be a positive integer; got "-2"/],
  ];
  for (const [args, pattern] of cases) {
    const res = run(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.match(res.stderr, pattern);
    assert.equal(readFileSync(file, "utf8"), "{not json");
  }
  const corrupt = run(["done", "1"], file);
  assert.equal(corrupt.code, 1);
  assert.match(corrupt.stderr, /Could not parse/);
  assert.equal(readFileSync(file, "utf8"), "{not json");
});

test("help rejects extra arguments", () => {
  const file = tempFile();
  const res = run(["help", "add"], file);
  assert.equal(res.code, 2);
  assert.match(res.stderr, /^Error: help does not take arguments/);
  assert.match(res.stderr, /Usage: todo7/);
  assert.equal(run(["-h", "now"], file).code, 2);
  assert.equal(run(["--help"], file).stdout, USAGE);
  assert.equal(run([], file).stdout, USAGE);
  assert.equal(existsSync(file), false);
});

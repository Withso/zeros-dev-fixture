import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { tempFile } from "../tests/helpers.ts";

const guide = readFileSync(new URL("../../../docs/run7/troubleshooting.md", import.meta.url), "utf8");

function firstLine(stderr: string): string {
  return stderr.split("\n")[0];
}

function assertExactUsage(args: string[], message: string): void {
  const file = tempFile();
  const result = run(args, file);
  assert.equal(result.code, 2, args.join(" "));
  assert.equal(result.stdout, "");
  assert.equal(firstLine(result.stderr), message);
  assert.match(result.stderr, /Usage: todo7/);
  assert.ok(guide.includes(message), message);
}

test("blank add text prints its troubleshooting message", () => {
  assertExactUsage(
    ["add"],
    "Error: add requires some text; task text cannot be blank or whitespace-only.",
  );
});

test("an unknown command prints its troubleshooting message", () => {
  assertExactUsage(["frobnicate"], 'Error: unknown command "frobnicate".');
});

test("a repeated verbose flag prints its troubleshooting message", () => {
  assertExactUsage(["--verbose", "list", "--verbose"], "Error: --verbose was given more than once.");
});

test("edit with no change prints its troubleshooting message", () => {
  assertExactUsage(
    ["edit", "1"],
    "Error: edit requires a new text, --tag, --clear-tags, --due, or --clear-due.",
  );
});

test("clear-done with an argument prints its troubleshooting message", () => {
  assertExactUsage(["clear-done", "please"], "Error: clear-done does not take positional arguments.");
});

test("help with an argument prints its troubleshooting message", () => {
  assertExactUsage(["help", "add"], "Error: help does not take arguments.");
});

test("list with a positional word prints its troubleshooting message", () => {
  assertExactUsage(["list", "work"], "Error: list does not take positional arguments.");
});

test("a missing id prints its troubleshooting message", () => {
  const message = "Error: no todo with id 9.";
  const result = run(["remove", "9"], tempFile());
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, message);
  assert.doesNotMatch(result.stderr, /Usage: todo7/);
  assert.ok(guide.includes(message));
  const dir = tempFile("as-dir");
  mkdirSync(dir);
  assert.match(run(["list"], dir).stderr, /^Error: Cannot use .* the path is a directory, not a todo file\.$/);
});

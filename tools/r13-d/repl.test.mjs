import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));

// Runs the REPL as a child process with the given text piped to stdin.
function run(input) {
  const text = Array.isArray(input) ? input.join("\n") + "\n" : input;
  const r = spawnSync(process.execPath, [REPL], { input: text, encoding: "utf8", timeout: 10_000 });
  assert.equal(r.error, undefined, "child process failed to run");
  return r;
}

test("evaluates an expression and exits cleanly", () => {
  const r = run(["1 + 2*3"]);
  assert.equal(r.stdout, "7\n");
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
});

test("prints one result per line and rounds floating-point noise", () => {
  const r = run(["2^10", "0.1 + 0.2", "10/4", "-(3-5)"]);
  assert.equal(r.stdout, "1024\n0.3\n2.5\n2\n");
});

test("no prompt or banner when stdin is piped; empty input is fine", () => {
  const r = run("");
  assert.equal(r.stdout, "");
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
});

test("ignores blank lines, surrounding whitespace and a missing final newline", () => {
  const r = run("\n   \n  1+1  \n\t\n2*5");
  assert.equal(r.stdout, "2\n10\n");
});

test(":set stores a variable that later lines can use", () => {
  const r = run([":set x 4", "x*2", ":set y x^2 + 1", "y"]);
  assert.equal(r.stdout, "x = 4\n8\ny = 17\n17\n");
});

test("pi, e and ans are predefined", () => {
  const r = run(["2+3", "ans*2", "ans", "cos(pi)", "e", "ans"]);
  assert.equal(r.stdout, "5\n10\n10\n-1\n2.71828182846\n2.71828182846\n");
  assert.equal(r.stderr, "");
});

test("definitions are reported and can be called", () => {
  const r = run(["f(x) = x*2", "g(a, b) = f(a) + b", "g(10, 1)", "max(f(3), 5, sqrt(16))"]);
  assert.equal(r.stdout, "defined f(x)\ndefined g(a, b)\n21\n6\n");
});

test(":vars lists variables in sorted order", () => {
  const r = run([":set zed 1", ":set alpha 2", ":vars"]);
  const listed = r.stdout.split("\n").slice(2).filter(Boolean);
  assert.deepEqual(listed, ["alpha = 2", "e = 2.71828182846", "pi = 3.14159265359", "zed = 1"]);
});

test(":funcs lists user-defined functions", () => {
  const empty = run([":funcs"]);
  assert.equal(empty.stdout, "(no user-defined functions)\n");
  const r = run(["sq(x) = x^2", "area(w, h) = w*h", ":funcs"]);
  assert.equal(r.stdout, "defined sq(x)\ndefined area(w, h)\narea(w, h)\nsq(x)\n");
});

test(":help lists every command", () => {
  const r = run([":help"]);
  for (const word of [":help", ":vars", ":funcs", ":set", ":history", ":quit", "!!", "!N"]) {
    assert.ok(r.stdout.includes(word), `help mentions ${word}`);
  }
  assert.equal(r.status, 0);
});

test(":history numbers every input, skipping blank lines", () => {
  const r = run(["1+1", "", "f(x) = x", ":set k 3", ":history"]);
  const hist = r.stdout.split("\n").slice(3).filter(Boolean);
  assert.deepEqual(hist, ["  1  1+1", "  2  f(x) = x", "  3  :set k 3", "  4  :history"]);
});

test("!! and !N re-run earlier inputs and echo them", () => {
  const r = run(["2+2", "10*10", "!!", "!1", "!!"]);
  assert.equal(r.stdout, "4\n100\n> 10*10\n100\n> 2+2\n4\n> 2+2\n4\n");
});

test(":quit, :q and :exit stop processing further input", () => {
  for (const cmd of [":quit", ":q", ":exit"]) {
    const r = run(["1", cmd, "2", "3"]);
    assert.equal(r.stdout, "1\n", cmd);
    assert.equal(r.status, 0);
  }
});

test("errors go to stderr, the session keeps going and exits 0", () => {
  const r = run(["1/0", "2+", "nope + 1", "g(1)", "sqrt(-4)", "sin(1,2)", "3*3"]);
  assert.equal(r.stdout, "9\n");
  const errs = r.stderr.trim().split("\n");
  assert.equal(errs.length, 6);
  assert.match(errs[0], /^error: Division by zero$/);
  assert.match(errs[1], /^error: Unexpected end of input at position 2$/);
  assert.match(errs[2], /Undefined variable "nope"/);
  assert.match(errs[3], /Undefined function "g"/);
  assert.match(errs[4], /sqrt of a negative number/);
  assert.match(errs[5], /sin expects 1 argument but got 2/);
  assert.equal(r.status, 0);
});

test("bad commands are reported: unknown command, :set usage, bad history reference", () => {
  const r = run([":wat", ":set", ":set 1x 2", ":set x", ":set f f(x) = 1", "!7", "!!!", "!", "ok = 1", "5"]);
  assert.equal(r.stdout, "5\n");
  const errs = r.stderr.trim().split("\n");
  assert.match(errs[0], /unknown command ":wat"/);
  assert.match(errs[1], /usage: :set NAME EXPR/);
  assert.match(errs[2], /usage: :set NAME EXPR/);
  assert.match(errs[3], /usage: :set NAME EXPR/);
  assert.match(errs[4], /^error: /);
  assert.match(errs[5], /no such history entry "!7"/);
  assert.match(errs[6], /no such history entry "!!!"/);
  assert.match(errs[7], /no such history entry "!"/);
});

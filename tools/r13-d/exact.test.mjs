import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { calc, Calculator, CalcError, Rational, parse, tokenize } from "./calc.mjs";
import { Rational as RationalDirect } from "./rational.mjs";

// Evaluates in exact mode and returns the result as text ("3/10").
const ex = (src, vars = {}, funcs = {}) => calc(src, vars, funcs, { exact: true }).toString();
const exThrows = (src, pattern, vars = {}, funcs = {}) =>
  assert.throws(
    () => calc(src, vars, funcs, { exact: true }),
    (err) => err instanceof CalcError && pattern.test(err.message),
    src,
  );

test("exact mode avoids floating-point error", () => {
  assert.equal(ex("0.1 + 0.2"), "3/10");
  assert.equal(ex("0.3 - 0.1"), "1/5");
  assert.notEqual(calc("0.1 + 0.2"), 0.3); // float mode is unchanged
  assert.equal(calc("0.1 + 0.2"), 0.30000000000000004);
  assert.ok(calc("1/3", {}, {}, { exact: true }) instanceof Rational);
  assert.equal(Rational, RationalDirect);
});

test("fractions are exact and reduced", () => {
  assert.equal(ex("1/3*3"), "1");
  assert.equal(ex("1/3 + 1/6"), "1/2");
  assert.equal(ex("2/4"), "1/2");
  assert.equal(ex("7/-2"), "-7/2");
  assert.equal(ex("-1/2 - -1/2"), "0");
  assert.equal(ex("(1/2)/(3/4)"), "2/3");
  assert.equal(ex("1/7 + 2/7 + 4/7"), "1");
});

test("precedence and associativity match float mode", () => {
  const sources = ["1+2*3", "2^3^2", "-2^2", "10-3-2", "8/4/2", "(1+2)/3", "2*3^2", "-(1+2)^2", "2^--2"];
  for (const src of sources) {
    assert.equal(Number(ex(src)), calc(src), src);
  }
  assert.equal(ex("2^-2^2"), "1/16");
  assert.equal(ex("2^3^2"), "512");
});

test("integer literals and decimals beyond double precision stay exact", () => {
  assert.equal(ex("123456789012345678901234567890 + 1"), "123456789012345678901234567891");
  assert.equal(ex("0.12345678901234567890123 * 100000000000000000000000"), "12345678901234567890123");
  assert.equal(ex("1e3/4"), "250");
  assert.equal(ex("2.5e-2"), "1/40");
  assert.equal(ex("9007199254740993 - 9007199254740992"), "1"); // 2^53 + 1 is not a double
});

test("integer powers, including negative ones and big results", () => {
  assert.equal(ex("2^-3"), "1/8");
  assert.equal(ex("(2/3)^3"), "8/27");
  assert.equal(ex("(-2)^3"), "-8");
  assert.equal(ex("(-1/2)^2"), "1/4");
  assert.equal(ex("5^0"), "1");
  assert.equal(ex("2^100"), "1267650600228229401496703205376");
});

test("non-integer or oversized exponents are errors", () => {
  exThrows("2^0.5", /integer/);
  exThrows("2^(1/2)", /integer/);
  exThrows("2^100000", /too large/);
  exThrows("0^-1", /Division by zero/);
  assert.equal(ex("0^0"), "1");
});

test("sqrt is exact when the result is rational; sin and cos are unavailable", () => {
  assert.equal(ex("sqrt(16/9)"), "4/3");
  assert.equal(ex("sqrt(0)"), "0");
  assert.equal(ex("sqrt(2.25)"), "3/2");
  exThrows("sqrt(2)", /sqrt\(2\) is not rational/);
  exThrows("sqrt(-4)", /negative/);
  exThrows("sin(0)", /sin is not available in exact mode/);
  exThrows("cos(1/2)", /cos is not available in exact mode/);
});

test("min and max compare exactly", () => {
  assert.equal(ex("max(1/3, 0.3, 1/4)"), "1/3");
  assert.equal(ex("min(1/3, 0.3, 1/4)"), "1/4");
  assert.equal(ex("max(5)"), "5");
  assert.equal(ex("min(-1/2, -1/3)"), "-1/2");
  exThrows("min()", /min expects at least 1 argument but got 0/);
});

test("variables may be numbers, BigInts or Rationals", () => {
  assert.equal(ex("x*3", { x: 0.1 }), "3/10");
  assert.equal(ex("x*3", { x: 2n }), "6");
  assert.equal(ex("x*3", { x: new Rational(1n, 3n) }), "1");
  assert.equal(ex("a + b", { a: 1, b: 0.5 }), "3/2");
  for (const bad of ["1", NaN, Infinity, null, undefined, {}]) {
    exThrows("x", /Variable "x" is not an exact number/, { x: bad });
  }
  exThrows("y", /Undefined variable "y"/);
});

test("user-defined functions work in exact mode", () => {
  const funcs = {};
  assert.equal(calc("third(x) = x/3", {}, funcs, { exact: true }), undefined);
  assert.equal(ex("third(1) + third(2)", {}, funcs), "1");
  calc("tenth() = 0.1", {}, funcs, { exact: true });
  assert.equal(ex("tenth()*10", {}, funcs), "1");
  assert.equal(ex("third(third(1))", {}, funcs), "1/9");
  assert.equal(ex("third(x)", { x: 1 }, funcs), "1/3"); // parameter shadows the global
  // A function defined in float mode can still be called exactly.
  calc("half(x) = x*0.5", {}, funcs);
  assert.equal(ex("half(3)", {}, funcs), "3/2");
});

test("exact-mode errors are CalcErrors", () => {
  exThrows("1/0", /Division by zero/);
  exThrows("1/(1/2 - 1/2)", /Division by zero/);
  exThrows("x/0", /Division by zero/, { x: 1 });
  exThrows("1e100000", /Exponent too large/);
  assert.throws(() => ex("1.2.3"), CalcError);
  assert.throws(() => ex("(1"), CalcError);
  assert.throws(() => ex("y(1)"), /Undefined function "y"/);
});

test("Calculator in exact mode keeps state and returns Rationals", () => {
  const c = new Calculator({ exact: true });
  assert.equal(c.run("third(x) = x/3"), undefined);
  const result = c.run("third(1)");
  assert.ok(result instanceof Rational);
  assert.ok(result.equals(new Rational(1n, 3n)));
  c.vars.k = new Rational(1n, 2n);
  assert.equal(c.run("k + third(3)").toString(), "3/2");
  assert.equal(new Calculator().run("1/4"), 0.25);
  assert.equal(new Calculator().exact, false);
});

test("number nodes only carry source text when exact parsing is requested", () => {
  assert.deepEqual(parse("0.10"), { type: "num", value: 0.1 });
  assert.deepEqual(parse("0.10", { exact: true }), { type: "num", value: 0.1, text: "0.10" });
  assert.equal(tokenize("1e3")[0].text, "1e3");
  assert.equal(tokenize("x")[0].text, undefined);
});

// ---- REPL --exact, driven through a child process

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));

function run(lines, args = []) {
  const r = spawnSync(process.execPath, [REPL, ...args], {
    input: lines.join("\n") + "\n",
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(r.error, undefined, "child process failed to run");
  return r;
}

test("repl --exact prints exact fractions", () => {
  const r = run(["1/3 + 1/6", "0.1 + 0.2", "6/3", "2^-3", "-(1/2)", "123456789012345678901234567890*10"], ["--exact"]);
  assert.equal(r.stdout, "1/2\n3/10\n2\n1/8\n-1/2\n1234567890123456789012345678900\n");
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
});

test("repl without --exact still uses floating point and has pi and e", () => {
  const r = run(["0.1 + 0.2", "1/3", "cos(pi)"]);
  assert.equal(r.stdout, "0.3\n0.333333333333\n-1\n");
  const exact = run(["pi", "e", "1/2"], ["--exact"]);
  assert.equal(exact.stdout, "1/2\n");
  assert.match(exact.stderr, /Undefined variable "pi"/);
  assert.match(exact.stderr, /Undefined variable "e"/);
});

test("repl --exact supports :set, :vars, ans and definitions with fractions", () => {
  const r = run([":set x 0.75", "x*4", "x/3", ":vars", "f(a) = a/7", "f(1) + f(6)"], ["--exact"]);
  assert.equal(r.stdout, "x = 3/4\n3\n1/4\nans = 1/4\nx = 3/4\ndefined f(a)\n1\n");
  assert.equal(run([":vars"], ["--exact"]).stdout, "(no variables)\n");
  const help = run([":help"], ["--exact"]);
  assert.match(help.stdout, /--exact/);
});

test("repl --exact reports exact-mode errors on stderr; unknown options exit 2", () => {
  const r = run(["sqrt(2)", "sin(1)", "2^0.5", "1/0", "3"], ["--exact"]);
  assert.equal(r.stdout, "3\n");
  const errs = r.stderr.trim().split("\n");
  assert.equal(errs.length, 4);
  assert.match(errs[0], /sqrt\(2\) is not rational/);
  assert.match(errs[1], /sin is not available in exact mode/);
  assert.match(errs[2], /integer/);
  assert.match(errs[3], /Division by zero/);
  assert.equal(r.status, 0);

  const bad = run(["1+1"], ["--bogus"]);
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, "");
  assert.match(bad.stderr, /unknown option "--bogus"/);
  assert.match(bad.stderr, /usage: node tools\/r13-d\/repl\.mjs \[--exact\]/);
});

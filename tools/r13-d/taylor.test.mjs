import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse, calc, format, taylor, CalcError } from "./calc.mjs";
import { taylor as taylorDirect, MAX_ORDER } from "./taylor.mjs";

const t = (src, options) => format(taylor(src, options));

test("sin series at several orders", () => {
  assert.equal(t("sin(x)", { order: 0 }), "0");
  assert.equal(t("sin(x)", { order: 1 }), "x");
  assert.equal(t("sin(x)", { order: 3 }), "x - x^3/6");
  assert.equal(t("sin(x)", { order: 5 }), "x - x^3/6 + x^5/120");
  assert.equal(t("sin(x)", { order: 7 }), "x - x^3/6 + x^5/120 - x^7/5040");
});

test("cos and exp series", () => {
  assert.equal(t("cos(x)", { order: 4 }), "1 - x^2/2 + x^4/24");
  assert.equal(t("exp(x)", { order: 4 }), "1 + x + x^2/2 + x^3/6 + x^4/24");
  assert.equal(t("exp(2*x)", { order: 3 }), "1 + 2*x + 2*x^2 + 4*x^3/3");
});

test("logarithm, geometric and binomial series", () => {
  assert.equal(t("ln(1+x)", { order: 4 }), "x - x^2/2 + x^3/3 - x^4/4");
  assert.equal(t("1/(1-x)", { order: 4 }), "1 + x + x^2 + x^3 + x^4");
  assert.equal(t("sqrt(1+x)", { order: 3 }), "1 + x/2 - x^2/8 + x^3/16");
  assert.equal(t("(1+x)^3", { order: 5 }), "1 + 3*x + 3*x^2 + x^3");
});

test("polynomials stop at their degree and are reproduced exactly", () => {
  assert.equal(t("x^3 - 2*x + 5", { order: 5 }), "5 - 2*x + x^3");
  assert.equal(t("x^3 - 2*x + 5", { order: 20 }), "5 - 2*x + x^3");
  assert.equal(t("x^3 - 2*x + 5", { order: 2 }), "5 - 2*x");
  assert.equal(t("7", { order: 3 }), "7");
  assert.equal(t("-x^2", { order: 2 }), "-x^2");
});

test("expansion around a point other than zero", () => {
  assert.equal(t("x^2", { point: 1, order: 2 }), "1 + 2*(x - 1) + (x - 1)^2");
  assert.equal(t("x^2", { point: -1, order: 2 }), "1 - 2*(x + 1) + (x + 1)^2");
  assert.equal(t("1/x", { point: 2, order: 3 }), "1/2 - (x - 2)/4 + (x - 2)^2/8 - (x - 2)^3/16");
  assert.equal(t("ln(x)", { point: 1, order: 3 }), "x - 1 - (x - 1)^2/2 + (x - 1)^3/3");
  assert.equal(t("x^2", { point: 0.5, order: 2 }), "1/4 + (x - 0.5) + (x - 0.5)^2");
});

test("order 0 is the constant term; a zero function gives 0", () => {
  assert.equal(t("exp(x)", { order: 0 }), "1");
  assert.equal(t("cos(x) + 4", { order: 0 }), "5");
  assert.equal(t("0*x"), "0");
  assert.equal(t("x - x"), "0");
});

test("defaults: variable x, point 0, order 5", () => {
  assert.equal(t("exp(x)"), "1 + x + x^2/2 + x^3/6 + x^4/24 + x^5/120");
  assert.equal(format(taylor("sin(x)", {})), t("sin(x)", { order: 5 }));
});

test("other variable names; other variables are constants", () => {
  assert.equal(t("sin(t)", { variable: "t", order: 3 }), "t - t^3/6");
  assert.equal(t("a*x^2", { order: 2, vars: { a: 3 } }), "3*x^2");
  assert.equal(t("a*exp(x)", { order: 2, vars: { a: 0.5 } }), "1/2 + x/2 + x^2/4");
  assert.equal(t("y", { order: 3, vars: { y: 4 } }), "4");
});

test("coefficients that are not fractions print as 12-digit decimals", () => {
  assert.equal(
    t("exp(x)", { point: 1, order: 2 }),
    "2.71828182846 + 2.71828182846*(x - 1) + 1.35914091423*(x - 1)^2",
  );
  assert.equal(t("sqrt(x)", { point: 2, order: 1 }), "1.41421356237 + 0.353553390593*(x - 2)");
});

test("floating-point noise counts as zero", () => {
  // sin(pi) is 1.2e-16, not 0, and every other derivative is +-cos(pi) or +-sin(pi).
  assert.equal(
    t("sin(x)", { point: Math.PI, order: 3 }),
    "-(x - 3.141592653589793) + (x - 3.141592653589793)^3/6",
  );
});

test("exp(x)*sin(x) matches its known series", () => {
  assert.equal(t("exp(x)*sin(x)", { order: 6 }), "x + x^2 + x^3/3 - x^5/30 - x^6/90");
});

test("high orders keep every digit of the factorials", () => {
  const text = t("exp(x)", { order: MAX_ORDER });
  assert.ok(text.endsWith("+ x^20/2432902008176640000"), text);
  assert.ok(text.startsWith("1 + x + x^2/2 + x^3/6"), text);
  assert.equal(text.split(" + ").length, 21);
});

// Compares the polynomial with the function near the expansion point.
function errorAt(src, point, order, h) {
  const poly = format(taylor(src, { point, order }));
  const x = point + h;
  return Math.abs(calc(poly, { x }) - calc(src, { x }));
}

test("the error shrinks like h^(order + 1) near the expansion point", () => {
  const cases = [["sin(x)", 0.3], ["exp(x)", 0], ["cos(x)", 1], ["ln(x)", 2], ["1/(1+x^2)", 0], ["sqrt(x)", 4], ["x*exp(x)", 0.5]];
  for (const [src, point] of cases) {
    for (const order of [2, 4]) {
      const coarse = errorAt(src, point, order, 0.2);
      const fine = errorAt(src, point, order, 0.1);
      assert.ok(coarse > 0, `${src} order ${order}`);
      assert.ok(fine < coarse / 2 ** (order + 1 - 1), `${src} order ${order}: ${fine} vs ${coarse}`);
    }
  }
  assert.ok(errorAt("x^3 - 2*x + 5", 1, 3, 0.7) < 1e-12);
});

test("the printed polynomial parses back and approximates the function", () => {
  const text = t("sin(x)", { order: 9 });
  assert.equal(format(parse(text)), text);
  assert.ok(Math.abs(calc(text, { x: 0.7 }) - Math.sin(0.7)) < 1e-8);
  const shifted = t("exp(x)", { point: 1, order: 8 });
  assert.ok(Math.abs(calc(shifted, { x: 1.3 }) - Math.exp(1.3)) < 1e-9);
});

test("accepts an AST and does not mutate it", () => {
  const ast = parse("sin(x)*cos(x)");
  const before = structuredClone(ast);
  assert.equal(format(taylor(ast, { order: 4 })), t("sin(x)*cos(x)", { order: 4 }));
  assert.deepEqual(ast, before);
  assert.equal(t("sin(x)*cos(x)", { order: 4 }), "x - 2*x^3/3");
});

test("expressions that cannot be expanded are CalcErrors", () => {
  assert.throws(() => taylor("ln(x)"), /ln of a non-positive number/);
  assert.throws(() => taylor("1/x"), /Division by zero/);
  assert.throws(() => taylor("min(x, 1)"), /Cannot differentiate a call to "min"/);
  assert.throws(() => taylor("f(x)", { funcs: { f: { params: ["u"], body: parse("u") } } }), /Cannot differentiate a call to "f"/);
  assert.throws(() => taylor("y*x"), /Undefined variable "y"/);
  assert.throws(() => taylor("exp(1000 + x)"), /not finite/);
  assert.throws(() => taylor("f(x) = x"), /not a definition/);
  assert.throws(() => taylor("1 +"), CalcError);
});

test("option validation", () => {
  const bad = [
    { variable: "1x" }, { variable: 7 }, { point: NaN }, { point: "0" }, { point: Infinity },
    { order: -1 }, { order: 1.5 }, { order: MAX_ORDER + 1 }, { order: "3" },
  ];
  for (const options of bad) {
    assert.throws(() => taylor("x", options), TypeError, JSON.stringify(options));
  }
  assert.throws(() => taylor(null), TypeError);
  assert.equal(taylor, taylorDirect);
});

// ---- REPL :taylor, driven through a child process

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));

function run(input, args = []) {
  const r = spawnSync(process.execPath, [REPL, ...args], {
    input: input.join("\n") + "\n",
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(r.error, undefined, "child process failed to run");
  return r;
}

test("repl :taylor prints Taylor polynomials", () => {
  const r = run([":taylor x 0 5 sin(x)", ":taylor x 2 3 1/x", ":taylor x -1 2 x^2", ":taylor t 0 3 exp(t)", ":taylor x 0 3 sqrt(1+x)"]);
  assert.equal(
    r.stdout,
    "x - x^3/6 + x^5/120\n1/2 - (x - 2)/4 + (x - 2)^2/8 - (x - 2)^3/16\n1 - 2*(x + 1) + (x + 1)^2\n1 + t + t^2/2 + t^3/6\n1 + x/2 - x^2/8 + x^3/16\n",
  );
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
});

test("repl :taylor uses variables and user-defined functions, also in exact mode", () => {
  const floats = run([":set a 3", ":taylor x 0 2 a*x^2"]);
  assert.equal(floats.stdout, "a = 3\n3*x^2\n");
  const exact = run([":set a 1/2", ":taylor x 0 2 a*exp(x)"], ["--exact"]);
  assert.equal(exact.stdout, "a = 1/2\n1/2 + x/2 + x^2/4\n");
  assert.equal(exact.stderr, "");
});

test("repl :taylor reports usage and expansion errors, and is listed in :help", () => {
  const r = run([":taylor", ":taylor x 0 5", ":taylor x a 5 x", ":taylor x 0 25 sin(x)", ":taylor x 0 3 ln(x)", ":taylor x 0 3 min(x, 1)", "7"]);
  assert.equal(r.stdout, "7\n");
  const errs = r.stderr.trim().split("\n");
  assert.equal(errs.length, 6);
  assert.deepEqual(errs.slice(0, 3), Array(3).fill("error: usage: :taylor NAME POINT ORDER EXPR"));
  assert.match(errs[3], /order to be an integer from 0 to 20/);
  assert.match(errs[4], /ln of a non-positive number/);
  assert.match(errs[5], /Cannot differentiate a call to "min"/);
  assert.match(run([":help"]).stdout, /:taylor NAME POINT ORDER EXPR/);
});

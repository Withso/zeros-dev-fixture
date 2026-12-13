import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse, calc, format, derivative, findRoot, integrate, CalcError } from "./calc.mjs";
import { findRoot as findRootDirect, integrate as integrateDirect } from "./numeric.mjs";

const near = (actual, expected, tolerance = 1e-9, message = "") =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message} expected ${expected}, got ${actual}`);

// ---- findRoot: Newton's method

test("findRoot: square root of 2 from either side", () => {
  near(findRoot("x^2 - 2", { guess: 1 }), Math.SQRT2);
  near(findRoot("x^2 - 2", { guess: -1 }), -Math.SQRT2);
  near(findRoot("x^2 - 2", { guess: 100 }), Math.SQRT2);
});

test("findRoot: transcendental equations", () => {
  near(findRoot("cos(x) - x", { guess: 1 }), 0.7390851332151607);
  near(findRoot("exp(x) - 3", { guess: 1 }), Math.log(3));
  near(findRoot("ln(x) - 1", { guess: 2 }), Math.E);
  near(findRoot("x*exp(x) - 1", { guess: 0.5 }), 0.5671432904097838);
  near(findRoot("sin(x)", { guess: 3 }), Math.PI);
});

test("findRoot: an exact starting point is returned as is", () => {
  assert.equal(findRoot("x - 5", { guess: 5 }), 5);
  assert.equal(findRoot("x^2 - 9", { guess: 3 }), 3);
});

test("findRoot: custom variable name, variables and user-defined functions", () => {
  near(findRoot("t^3 - 8", { variable: "t", guess: 1 }), 2);
  near(findRoot("x^2 - c", { guess: 1, vars: { c: 9 } }), 3);
  const funcs = {};
  calc("f(x) = x^2 + 1", {}, funcs);
  near(findRoot("f(x) - 10", { guess: 1, funcs }), 3);
});

test("findRoot: falls back to a finite difference when the expression cannot be differentiated", () => {
  assert.throws(() => derivative("max(x, 0) - 2"), CalcError);
  near(findRoot("max(x, 0) - 2", { guess: 1 }), 2);
  near(findRoot("min(x, 10) - 4", { guess: 1 }), 4);
});

test("findRoot: a double root still converges", () => {
  near(findRoot("(x - 1)^2", { guess: 3 }), 1, 1e-8);
});

test("findRoot: accepts an AST and respects the tolerance and iteration options", () => {
  near(findRoot(parse("x^2 - 4"), { guess: 3 }), 2);
  assert.throws(() => findRoot("x^2 - 2", { guess: 100, maxIterations: 3 }), /Did not converge after 3 iterations/);
  near(findRoot("x^2 - 2", { guess: 1, tolerance: 1e-3 }), Math.SQRT2, 1e-3);
});

test("findRoot: failures are CalcErrors", () => {
  assert.throws(() => findRoot("x^2 + 1", { guess: 0 }), /Derivative is zero at x = 0/);
  assert.throws(() => findRoot("x^2 + 1", { guess: 1, maxIterations: 30 }), CalcError);
  assert.throws(() => findRoot("exp(x)", { guess: 1000 }), /Expression is not finite at x = 1000/);
  assert.throws(() => findRoot("y + x", { guess: 1 }), /Undefined variable "y"/);
  assert.throws(() => findRoot("f(x) = x", { guess: 1 }), /not a definition/);
});

// ---- findRoot: bisection

test("findRoot: bisection on a bracket, in either order", () => {
  near(findRoot("x^3 - x - 2", { bracket: [1, 2] }), 1.5213797068045676, 1e-11);
  near(findRoot("x^3 - x - 2", { bracket: [2, 1] }), 1.5213797068045676, 1e-11);
  near(findRoot("cos(x)", { bracket: [0, 3] }), Math.PI / 2, 1e-11);
  near(findRoot("x - 1e6", { bracket: [-1e9, 1e9] }), 1e6, 1e-5);
});

test("findRoot: a root at a bracket end is returned directly", () => {
  assert.equal(findRoot("x - 2", { bracket: [2, 5] }), 2);
  assert.equal(findRoot("x - 5", { bracket: [2, 5] }), 5);
});

test("findRoot: brackets without a sign change or around a pole are rejected", () => {
  assert.throws(() => findRoot("x^2 + 1", { bracket: [-1, 1] }), /does not change sign/);
  assert.throws(() => findRoot("1/x", { bracket: [-1, 2] }), /discontinuity/);
});

test("findRoot: option validation", () => {
  const bad = [
    {},
    { guess: 1, bracket: [0, 2] },
    { guess: NaN },
    { guess: "1" },
    { guess: 1, variable: "1x" },
    { guess: 1, tolerance: 0 },
    { guess: 1, tolerance: -1 },
    { guess: 1, maxIterations: 0 },
    { guess: 1, maxIterations: 1.5 },
    { bracket: [1] },
    { bracket: [1, 1] },
    { bracket: [0, Infinity] },
    { bracket: "ab" },
  ];
  for (const options of bad) {
    assert.throws(() => findRoot("x", options), TypeError, JSON.stringify(options));
  }
  assert.throws(() => findRoot(null, { guess: 1 }), TypeError);
  assert.throws(() => findRoot("1 +", { guess: 1 }), CalcError);
  assert.equal(findRoot, findRootDirect);
});

// ---- integrate

test("integrate: polynomials", () => {
  near(integrate("x^2", "x", 0, 3), 9);
  near(integrate("3*x^2 + 2*x", "x", 0, 2), 12);
  near(integrate("5", "x", -2, 4), 30);
  near(integrate("x^3 - x", "x", -1, 2), 2.25);
});

test("integrate: trigonometric functions", () => {
  near(integrate("sin(x)", "x", 0, Math.PI), 2);
  near(integrate("cos(x)", "x", 0, Math.PI / 2), 1);
  near(integrate("sin(x)", "x", 0, 2 * Math.PI), 0);
  near(integrate("sin(2*x)", "x", 0, Math.PI), 0);
  near(integrate("sin(x)^2", "x", 0, Math.PI), Math.PI / 2);
});

test("integrate: exp, ln, reciprocals and roots", () => {
  near(integrate("exp(x)", "x", 0, 1), Math.E - 1);
  near(integrate("1/x", "x", 1, Math.E), 1);
  near(integrate("ln(x)", "x", 1, Math.E), 1);
  near(integrate("1/(1+x^2)", "x", 0, 1), Math.PI / 4);
  near(integrate("sqrt(x)", "x", 0, 1), 2 / 3, 1e-7); // the square root's slope is infinite at 0
});

test("integrate: reversed and empty intervals", () => {
  near(integrate("x^2", "x", 3, 0), -9);
  assert.equal(integrate("x^2", "x", 2, 2), 0);
  assert.throws(() => integrate("1/x", "x", 0, 0), CalcError); // still reports expression errors
});

test("integrate: variables, other names and user-defined functions", () => {
  near(integrate("a*t^2 + b", "t", 0, 1, { vars: { a: 3, b: 2 } }), 3);
  const funcs = {};
  calc("g(u) = u*u", {}, funcs);
  near(integrate("g(x) + 1", "x", 0, 3, { funcs }), 12);
});

test("integrate: singularities fail loudly instead of returning garbage", () => {
  assert.throws(() => integrate("1/x", "x", -1, 1), CalcError);
  assert.throws(() => integrate("1/(x-1/3)", "x", 0, 1), CalcError);
  assert.throws(() => integrate("ln(x)", "x", 0, 1), CalcError);
  assert.throws(() => integrate("x^2", "x", 0, 3, { maxEvaluations: 10 }), /did not converge within 10 evaluations/);
});

test("integrate: argument validation", () => {
  assert.throws(() => integrate("x", "1x", 0, 1), TypeError);
  assert.throws(() => integrate("x", "x", NaN, 1), TypeError);
  assert.throws(() => integrate("x", "x", 0, Infinity), TypeError);
  assert.throws(() => integrate("x", "x", "0", 1), TypeError);
  assert.throws(() => integrate("x", "x", 0, 1, { tolerance: 0 }), TypeError);
  assert.throws(() => integrate("x", "x", 0, 1, { maxEvaluations: 0 }), TypeError);
  assert.throws(() => integrate(null, "x", 0, 1), TypeError);
  assert.throws(() => integrate("f(x) = x", "x", 0, 1), /not a definition/);
  assert.equal(integrate, integrateDirect);
});

test("integrate: the integral of a derivative recovers the function (fundamental theorem)", () => {
  for (const f of ["x^3", "sin(x)", "exp(x)", "ln(x)", "x*sin(x)", "sqrt(x)", "x/(1+x^2)", "2^x"]) {
    const df = format(derivative(f));
    const expected = calc(f, { x: 2 }) - calc(f, { x: 0.5 });
    near(integrate(df, "x", 0.5, 2), expected, 1e-8, f);
  }
});

test("findRoot and derivative together: stationary points", () => {
  near(findRoot(format(derivative("x^2 - 4*x + 1")), { guess: 0 }), 2);
  near(findRoot(format(derivative("x*exp(-x)")), { guess: 0.5 }), 1);
  near(findRoot(format(derivative("sin(x) + cos(x)")), { guess: 1 }), Math.PI / 4);
});

// ---- REPL :solve and :int, driven through a child process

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

test("repl :solve finds roots from a guess or a bracket", () => {
  const r = run([":solve x 1 x^2-2", ":solve x [0, 3] x^2-2", ":solve x 1 2*x-3", ":solve t -1 t^3+8", ":solve x [0, pi] cos(x)"]);
  assert.equal(r.stdout, "1.41421356237\n1.41421356237\n1.5\n-2\n1.57079632679\n");
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
});

test("repl :int integrates over a bracket using variables and functions", () => {
  const r = run([":int x [0, 1] x^2", ":int x [0, pi] sin(x)", ":set k 3", ":int t [0, k] t", "f(u) = 2*u", ":int x [1, max(2, 3)] f(x)"]);
  assert.equal(r.stdout, "0.333333333333\n2\nk = 3\n4.5\ndefined f(u)\n8\n");
  assert.equal(r.stderr, "");
});

test("repl --exact: :solve and :int use floating point with exact variables", () => {
  const r = run([":set k 1/4", ":solve x 1 x^2-k", ":int x [0, 1] k*x"], ["--exact"]);
  assert.equal(r.stdout, "k = 1/4\n0.5\n0.125\n");
  assert.equal(r.stderr, "");
});

test("repl :solve and :int report usage and numeric errors, and are listed in :help", () => {
  const r = run([":solve", ":solve x", ":solve x [1] x", ":int x 1 x", ":int x [0, 1]", ":solve x [1, 2] x^2+1", ":int x [-1, 1] 1/x", ":solve x 0 x^2+1", "7"]);
  assert.equal(r.stdout, "7\n");
  const errs = r.stderr.trim().split("\n");
  assert.equal(errs.length, 8);
  assert.deepEqual(errs.slice(0, 3), Array(3).fill("error: usage: :solve NAME GUESS|[A, B] EXPR"));
  assert.deepEqual(errs.slice(3, 5), Array(2).fill("error: usage: :int NAME [A, B] EXPR"));
  assert.match(errs[5], /does not change sign/);
  assert.match(errs[6], /Division by zero/);
  assert.match(errs[7], /Derivative is zero/);
  const help = run([":help"]).stdout;
  assert.match(help, /:solve NAME GUESS EXPR/);
  assert.match(help, /:int NAME \[A, B\] EXPR/);
});

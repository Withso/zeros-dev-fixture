import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse, calc, format, derivative, isBuiltin, CalcError } from "./calc.mjs";
import { derivative as derivativeDirect } from "./derivative.mjs";

const d = (src, variable) => format(derivative(src, variable));

test("constants and variables", () => {
  assert.equal(d("5"), "0");
  assert.equal(d("3.5"), "0");
  assert.equal(d("x"), "1");
  assert.equal(d("y"), "0");
  assert.equal(d("x", "y"), "0");
  assert.equal(d("y", "y"), "1");
});

test("sums, differences and negation", () => {
  assert.equal(d("x+x"), "2");
  assert.equal(d("x-5"), "1");
  assert.equal(d("5-x"), "-1");
  assert.equal(d("-x"), "-1");
  assert.equal(d("-(x^2)"), "-(2*x)");
  assert.equal(d("x^2+3*x"), "2*x + 3");
  assert.equal(d("x - 3*x"), "-2");
});

test("constant multiples and divisors", () => {
  assert.equal(d("3*x"), "3");
  assert.equal(d("x*3"), "3");
  assert.equal(d("2*x^3"), "6*x^2");
  assert.equal(d("x/2"), "1/2");
  assert.equal(d("x^2/3"), "2*x/3");
  assert.equal(d("-4*x"), "-4");
});

test("power rule", () => {
  assert.equal(d("x^2"), "2*x");
  assert.equal(d("x^3"), "3*x^2");
  assert.equal(d("x^1"), "1");
  assert.equal(d("x^0"), "0");
  assert.equal(d("x^-1"), "-x^-2");
  assert.equal(d("x^-2"), "-2*x^-3");
  assert.equal(d("x^0.5"), "0.5*x^-0.5");
  assert.equal(d("(x^2+1)^3"), "3*(x^2 + 1)^2*(2*x)");
});

test("product rule", () => {
  assert.equal(d("x*sin(x)"), "sin(x) + x*cos(x)");
  assert.equal(d("x^2*sin(x)"), "2*x*sin(x) + x^2*cos(x)");
  assert.equal(d("x*cos(x)"), "cos(x) - x*sin(x)");
  assert.equal(d("sin(x)*cos(x)"), "cos(x)*cos(x) - sin(x)*sin(x)");
  assert.equal(d("x*y"), "y");
  assert.equal(d("y*x^2"), "y*(2*x)");
});

test("quotient rule", () => {
  assert.equal(d("1/x"), "-1/x^2");
  assert.equal(d("x/(x+1)"), "1/(x + 1)^2");
  assert.equal(d("(x+1)/(x-2)"), "(x - 2 - (x + 1))/(x - 2)^2");
  assert.equal(d("1/x^2"), "-(2*x)/x^4");
  assert.equal(d("x/x"), "0");
});

test("sin and cos with the chain rule", () => {
  assert.equal(d("sin(x)"), "cos(x)");
  assert.equal(d("cos(x)"), "-sin(x)");
  assert.equal(d("sin(2*x)"), "2*cos(2*x)");
  assert.equal(d("cos(2*x)"), "-2*sin(2*x)");
  assert.equal(d("sin(x^2)"), "2*x*cos(x^2)");
  assert.equal(d("sin(x)^2"), "2*sin(x)*cos(x)");
  assert.equal(d("sin(cos(x))"), "-(sin(x)*cos(cos(x)))");
});

test("sqrt, exp and ln with the chain rule", () => {
  assert.equal(d("sqrt(x)"), "1/(2*sqrt(x))");
  assert.equal(d("sqrt(x^2+1)"), "2*x/(2*sqrt(x^2 + 1))");
  assert.equal(d("exp(x)"), "exp(x)");
  assert.equal(d("exp(2*x)"), "2*exp(2*x)");
  assert.equal(d("exp(x^2)"), "2*x*exp(x^2)");
  assert.equal(d("ln(x)"), "1/x");
  assert.equal(d("ln(x^2+1)"), "2*x/(x^2 + 1)");
});

test("variable exponents", () => {
  assert.equal(d("2^x"), "2^x*ln(2)");
  assert.equal(d("y^x"), "y^x*ln(y)");
  assert.equal(d("x^x"), "x^x*(ln(x) + 1)");
  assert.equal(d("x^y"), "y*x^(y - 1)");
  assert.equal(d("x^(x+1)"), "x^(x + 1)*(ln(x) + (x + 1)/x)");
});

test("other variables are constants; differentiate with respect to any name", () => {
  assert.equal(d("x*y", "y"), "x");
  assert.equal(d("x*y + y^2", "y"), "x + 2*y");
  assert.equal(d("a*x^2 + b*x + c"), "a*(2*x) + b");
  assert.equal(d("a*x^2 + b*x + c", "c"), "1");
  assert.equal(d("sin(y)"), "0");
  assert.equal(d("max(y, 2) + x"), "1");
});

test("results are simplified: no 0 or 1 factors or terms", () => {
  assert.equal(d("x*1"), "1");
  assert.equal(d("1*x"), "1");
  assert.equal(d("0*x"), "0");
  assert.equal(d("x+0"), "1");
  assert.equal(d("(x+1)-x"), "0");
  assert.equal(d("2*3*x"), "2*3");
  assert.equal(d("3*(2*x^2)"), "12*x");
});

test("higher derivatives", () => {
  assert.equal(format(derivative(derivative("x^3"))), "6*x");
  assert.equal(format(derivative(derivative("sin(x)"))), "-sin(x)");
  assert.equal(format(derivative(derivative(derivative("x^4")))), "24*x");
  assert.equal(format(derivative(derivative("exp(2*x)"))), "4*exp(2*x)");
});

test("min, max, unknown functions and definitions cannot be differentiated", () => {
  assert.throws(() => derivative("min(x, 1)"), { name: "CalcError", message: /Cannot differentiate a call to "min"/ });
  assert.throws(() => derivative("max(x, 2)"), /Cannot differentiate a call to "max"/);
  assert.throws(() => derivative("f(x)"), /Cannot differentiate a call to "f"/);
  assert.throws(() => derivative("sin(x, 2)"), /sin expects 1 argument but got 2/);
  assert.throws(() => derivative("f(x) = x"), /Cannot differentiate a definition/);
  assert.equal(d("f(y)"), "0"); // does not depend on x
  assert.ok(new CalcError("x") instanceof Error);
});

test("argument validation", () => {
  for (const bad of [1, "", "1x", "x y", null, {}, "x+1"]) {
    assert.throws(() => derivative("x", bad), TypeError, JSON.stringify(bad));
  }
  for (const bad of [null, undefined, 42, {}, { type: "nope" }, []]) {
    assert.throws(() => derivative(bad), TypeError, JSON.stringify(bad));
  }
  assert.throws(() => derivative("1 +"), CalcError);
  assert.equal(derivative, derivativeDirect);
});

test("accepts source text or an AST, never mutates the input and returns an independent tree", () => {
  const src = "x^2*sin(x) + y";
  assert.deepEqual(derivative(src), derivative(parse(src)));
  const ast = parse("x*y");
  const before = structuredClone(ast);
  const result = derivative(ast, "y");
  assert.deepEqual(ast, before);
  result.name = "changed";
  assert.deepEqual(ast, before);
});

// Compares the symbolic derivative with a central finite difference.
function checkNumerically(src, x, y = 0.7) {
  const h = 1e-5;
  const analytic = calc(format(derivative(src)), { x, y });
  const numeric = (calc(src, { x: x + h, y }) - calc(src, { x: x - h, y })) / (2 * h);
  assert.ok(
    Math.abs(analytic - numeric) <= 1e-5 * Math.max(1, Math.abs(analytic)),
    `d/dx ${src} at x=${x}: symbolic ${analytic}, numeric ${numeric}`,
  );
}

const SMOOTH = [
  "x", "5", "y", "x^2", "x^3", "x^0.5", "x^-1", "2*x", "x*x", "-x", "-(x^2)", "x - 3*x", "x*y + y^2",
  "x^2*sin(x)", "sin(x)", "cos(x)", "sin(x)^2", "sin(cos(x))", "sqrt(x)", "sqrt(x^2+1)", "exp(x)",
  "exp(2*x)", "exp(sin(x))*ln(x)", "ln(x)", "ln(x^2+1)", "1/x", "x/(x+1)", "(x+1)/(x-2)", "2^x", "y^x", "x^y",
  "x^x", "x^(x+1)", "(x^2+1)^3", "(x^2)^3", "x^2/(y+1)", "sin(x)*cos(x)/x", "(1+x)^(1/2)", "x^3 - 2*x^2 + x - 7",
];

test("symbolic derivatives match finite differences at several points", () => {
  for (const src of SMOOTH) {
    for (const x of [0.6, 1.3, 2.1]) checkNumerically(src, x);
  }
});

test("second derivatives match finite differences of the first derivative", () => {
  const h = 1e-4;
  for (const src of ["x^3*sin(x)", "exp(x)*ln(x)", "1/x", "sqrt(x)*x", "x^x"]) {
    for (const x of [0.8, 1.5]) {
      const first = (t) => calc(format(derivative(src)), { x: t });
      const analytic = calc(format(derivative(derivative(src))), { x });
      const numeric = (first(x + h) - first(x - h)) / (2 * h);
      assert.ok(Math.abs(analytic - numeric) <= 1e-4 * Math.max(1, Math.abs(analytic)), `${src} at ${x}`);
    }
  }
});

test("formatted derivatives parse back and are stable", () => {
  for (const src of SMOOTH) {
    const text = format(derivative(src));
    assert.equal(format(parse(text)), text, src);
  }
});

test("ln: natural logarithm", () => {
  assert.equal(calc("ln(1)"), 0);
  assert.equal(calc("ln(e)", { e: Math.E }), 1);
  assert.ok(Math.abs(calc("ln(exp(2))") - 2) < 1e-12);
  assert.ok(Math.abs(calc("ln(x*y)", { x: 3, y: 5 }) - Math.log(15)) < 1e-12);
  assert.throws(() => calc("ln(0)"), /ln of a non-positive number/);
  assert.throws(() => calc("ln(-1)"), CalcError);
  assert.throws(() => calc("ln(1, 2)"), /ln expects 1 argument but got 2/);
  assert.throws(() => calc("ln()"), CalcError);
  assert.ok(isBuiltin("ln"));
});

test("exp: natural exponential", () => {
  assert.equal(calc("exp(0)"), 1);
  assert.equal(calc("exp(1)"), Math.E);
  assert.equal(calc("exp(-1)"), Math.exp(-1));
  assert.equal(calc("exp(1000)"), Infinity);
  assert.throws(() => calc("exp(1, 2)"), /exp expects 1 argument but got 2/);
  assert.ok(isBuiltin("exp"));
});

test("ln and exp are unavailable in exact mode and cannot be redefined", () => {
  assert.throws(() => calc("ln(1)", {}, {}, { exact: true }), /ln is not available in exact mode/);
  assert.throws(() => calc("exp(0)", {}, {}, { exact: true }), /exp is not available in exact mode/);
  assert.throws(() => calc("ln(x) = x"), /Cannot redefine built-in function "ln"/);
  assert.throws(() => calc("exp(x) = x"), /Cannot redefine built-in function "exp"/);
});

// ---- REPL :diff, driven through a child process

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

test("repl :diff prints derivatives with respect to the named variable", () => {
  const r = run([":diff x x^2*sin(x)", ":diff y x*y + y^2", ":diff x 5", ":diff t exp(2*t)", ":diff x ln(x) + 1/x"]);
  assert.equal(r.stdout, "2*x*sin(x) + x^2*cos(x)\nx + 2*y\n0\n2*exp(2*t)\n1/x - 1/x^2\n");
  assert.equal(r.stderr, "");
  assert.equal(r.status, 0);
});

test("repl :diff reports errors, does not evaluate, and is listed in :help", () => {
  const r = run([":diff", ":diff x", ":diff 1x x^2", ":diff x min(x, 2)", ":diff x 1 +", ":diff x 1/0*x", ":diff x f(x) = x"]);
  assert.equal(r.stdout, "1/0\n");
  const errs = r.stderr.trim().split("\n");
  assert.equal(errs.length, 6);
  assert.deepEqual(errs.slice(0, 3), Array(3).fill("error: usage: :diff NAME EXPR"));
  assert.match(errs[3], /Cannot differentiate a call to "min"/);
  assert.match(errs[4], /Unexpected end of input/);
  assert.match(errs[5], /Cannot differentiate a definition/);
  assert.match(run([":help"]).stdout, /:diff NAME EXPR/);
});

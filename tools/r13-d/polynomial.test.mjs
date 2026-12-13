import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Polynomial, Rational, CalcError, calc } from "./calc.mjs";
import * as direct from "./polynomial.mjs";
import { createSession } from "./repl.mjs";

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));
const P = (src) => Polynomial.parse(src);
const r = (n, d = 1n) => new Rational(BigInt(n), BigInt(d));
const close = (actual, expected, tolerance = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} is not ${expected}`);
const closeAll = (actual, expected, tolerance) => {
  assert.equal(actual.length, expected.length, `${actual} vs ${expected}`);
  actual.forEach((a, i) => close(a, expected[i], tolerance));
};
const rejects = (fn, pattern) => assert.throws(fn, (e) => e instanceof CalcError && pattern.test(e.message));

test("the facade exports Polynomial", () => {
  assert.equal(Polynomial, direct.Polynomial);
});

test("the constructor trims zeros and accepts numbers, BigInts and Rationals", () => {
  const p = new Polynomial([1, 2n, r(1, 2), 0, 0]);
  assert.equal(p.degree, 2);
  assert.equal(p.toString(), "1/2*x^2 + 2*x + 1");
  assert.equal(new Polynomial().degree, -Infinity);
  assert.equal(new Polynomial([0, 0]).isZero(), true);
  assert.equal(new Polynomial([0.1]).coefficient(0).toString(), "1/10");
  assert.equal(p.coefficient(7).toString(), "0");
  assert.throws(() => new Polynomial("x"), TypeError);
  assert.throws(() => new Polynomial(["1"]), TypeError);
  rejects(() => new Polynomial([NaN]), /finite/);
  assert.equal(Object.isFrozen(p) && Object.isFrozen(p.coefficients), true);
});

test("parse expands products, powers, subtraction and negation", () => {
  assert.equal(P("(x + 1)^3").toString(), "x^3 + 3*x^2 + 3*x + 1");
  assert.equal(P("(x - 1)*(x + 2)^2").toString(), "x^3 + 3*x^2 - 4");
  assert.equal(P("-x^2 + 3 - (x - 2)").toString(), "-x^2 - x + 5");
  assert.equal(P("(x - 1)*(x + 1) - x^2").toString(), "-1");
  assert.equal(P("x - x").toString(), "0");
  assert.equal(P("2^10").toString(), "1024");
  assert.equal(P("x^0").toString(), "1");
  assert.equal(P("(x + 1)^2^2").toString(), P("(x + 1)^4").toString());
});

test("parse is exact with fractions and decimals", () => {
  assert.equal(P("x/2 + 1/3").toString(), "1/2*x + 1/3");
  assert.equal(P("(2*x + 1)/4").toString(), "1/2*x + 1/4");
  assert.equal(P("0.1*x + 0.2").toString(), "1/10*x + 1/5");
  assert.equal(P("3*(1/3)*x").toString(), "x");
  assert.equal(P("x*x*x/6").coefficient(3).toString(), "1/6");
});

test("parse accepts another variable name and a parsed AST", () => {
  assert.equal(Polynomial.parse("t^2 + t", "t").toString("t"), "t^2 + t");
  rejects(() => Polynomial.parse("x + 1", "t"), /Expected a polynomial in t but found "x"/);
});

test("parse rejects what is not a polynomial", () => {
  rejects(() => P("y + 1"), /found "y"/);
  rejects(() => P("sin(x)"), /call to "sin" is not allowed/);
  rejects(() => P("1/x"), /Cannot divide by an expression containing the variable/);
  rejects(() => P("x/0"), /Division by zero/);
  rejects(() => P("x^-1"), /non-negative whole numbers/);
  rejects(() => P("x^0.5"), /non-negative whole numbers/);
  rejects(() => P("x^x"), /non-negative whole numbers/);
  rejects(() => P("f(x) = x"), /not a definition/);
  rejects(() => P("(x + 1)^3000"), /Degree above 2000/);
  rejects(() => P("x^1e9"), /Degree above/);
  rejects(() => P("1 +"), /Unexpected/);
});

test("toString round-trips through the calculator", () => {
  for (const src of ["x^3 - 2*x + 1/2", "-x^4 + x", "3", "-7/3*x", "x", "2*x^2 - 1/3*x + 1"]) {
    const p = P(src);
    for (const x of [0, 1, -2, 7]) {
      const viaCalc = calc(p.toString(), { x: new Rational(BigInt(x)) }, {}, { exact: true });
      assert.equal(String(viaCalc), String(p.evaluate(x)), `${src} at ${x}`);
    }
    assert.ok(P(p.toString()).equals(p));
  }
  assert.equal(new Polynomial().toString(), "0");
  assert.equal(P("x^2 - 1").toString("t"), "t^2 - 1");
});

test("add, sub, neg, scale and equals", () => {
  assert.equal(P("x^2 + 1").add(P("x - 1")).toString(), "x^2 + x");
  assert.equal(P("x^2 + 1").sub(P("x^2 - 1")).toString(), "2");
  assert.equal(P("x^2 + 1").sub(P("x^2 + 1")).isZero(), true);
  assert.equal(P("x + 1").neg().toString(), "-x - 1");
  assert.equal(P("x + 1").scale(r(1, 2)).toString(), "1/2*x + 1/2");
  assert.equal(P("x + 1").scale(0).isZero(), true);
  assert.equal(P("(x+1)^2").equals(P("x^2 + 2*x + 1")), true);
  assert.equal(P("x").equals(P("x + 1")), false);
  assert.equal(P("x").equals(P("x^2")), false);
});

test("mul and pow", () => {
  assert.equal(P("x + 1").mul(P("x - 1")).toString(), "x^2 - 1");
  assert.equal(P("x").mul(new Polynomial()).isZero(), true);
  assert.equal(P("x + 1").pow(0).toString(), "1");
  assert.equal(P("x + 1").pow(5).toString(), "x^5 + 5*x^4 + 10*x^3 + 10*x^2 + 5*x + 1");
  assert.equal(P("x + 1").pow(30).coefficient(15).toString(), "155117520");
  assert.equal(P("2*x").pow(10).toString(), "1024*x^10");
  rejects(() => P("x").pow(-1), /non-negative integer/);
  rejects(() => P("x").pow(1.5), /non-negative integer/);
  rejects(() => P("x + 1").pow(2001), /Degree above 2000/);
});

test("divmod satisfies dividend = quotient * divisor + remainder", () => {
  const { quotient, remainder } = P("x^3 - 1").divmod(P("x - 1"));
  assert.equal(quotient.toString(), "x^2 + x + 1");
  assert.equal(remainder.isZero(), true);
  const d = P("x^4 + 2*x^2 + 5*x - 3").divmod(P("2*x^2 - x + 1"));
  assert.equal(d.quotient.toString(), "1/2*x^2 + 1/4*x + 7/8");
  assert.equal(d.remainder.toString(), "45/8*x - 31/8");
  assert.equal(d.remainder.degree < 2, true);
  assert.equal(d.quotient.mul(P("2*x^2 - x + 1")).add(d.remainder).toString(), "x^4 + 2*x^2 + 5*x - 3");
  assert.equal(P("x + 1").divmod(P("x^2")).quotient.isZero(), true);
  assert.equal(P("x + 1").divmod(P("x^2")).remainder.toString(), "x + 1");
  assert.equal(new Polynomial().divmod(P("x")).remainder.isZero(), true);
  rejects(() => P("x").divmod(new Polynomial()), /Division by zero/);
});

test("random identities: (a*b)/b = a, and division reconstructs the dividend", () => {
  let state = 42;
  const next = () => (state = (state * 1103515245 + 12345) % 2147483648);
  const random = (deg) => new Polynomial(Array.from({ length: deg + 1 }, (_, i) => (i === deg ? 1 + (next() % 9) : (next() % 19) - 9)));
  for (let i = 0; i < 60; i++) {
    const a = random(next() % 6);
    const b = random(next() % 5);
    const { quotient, remainder } = a.mul(b).divmod(b);
    assert.ok(quotient.equals(a) && remainder.isZero(), `${a} * ${b}`);
    const c = random(next() % 7);
    const d = c.divmod(b);
    assert.ok(d.quotient.mul(b).add(d.remainder).equals(c));
    assert.ok(d.remainder.degree < b.degree);
  }
});

test("gcd is monic and handles zero and coprime inputs", () => {
  assert.equal(P("x^3 - 1").gcd(P("x^2 - 1")).toString(), "x - 1");
  assert.equal(P("2*x^2 - 2").gcd(P("4*x + 4")).toString(), "x + 1");
  assert.equal(P("x^2 + 1").gcd(P("x")).toString(), "1");
  assert.equal(P("x^2").gcd(new Polynomial()).toString(), "x^2");
  assert.equal(new Polynomial().gcd(new Polynomial()).isZero(), true);
  assert.equal(P("(x-1)^2*(x+3)").gcd(P("(x-1)*(x+5)")).toString(), "x - 1");
});

test("compose, derivative, integral and evaluate", () => {
  assert.equal(P("x^3 + x").compose(P("x + 1")).toString(), "x^3 + 3*x^2 + 4*x + 2");
  assert.equal(P("x^2").compose(P("x^2")).toString(), "x^4");
  assert.equal(P("x^2 + 1").compose(new Polynomial([3])).toString(), "10");
  assert.equal(P("x^3 + 3*x^2 - 4").derivative().toString(), "3*x^2 + 6*x");
  assert.equal(P("5").derivative().isZero(), true);
  assert.equal(P("3*x^2 + 6*x").integral().toString(), "x^3 + 3*x^2");
  assert.equal(P("x").integral().toString(), "1/2*x^2");
  assert.ok(P("x^4 - 3*x^2 + 7*x").integral().derivative().equals(P("x^4 - 3*x^2 + 7*x")));
  assert.equal(String(P("(x - 1)*(x + 2)^2").evaluate(3)), "50");
  assert.equal(String(P("x^2").evaluate(r(1, 3))), "1/9");
  assert.equal(String(P("x^2").evaluate(0.5)), "1/4");
  assert.equal(String(new Polynomial().evaluate(5)), "0");
  assert.throws(() => P("x").evaluate("1"), TypeError);
  rejects(() => P("x").evaluate(NaN), /finite/);
});

test("rationalRoots finds exact roots with multiplicities", () => {
  const show = (p) => p.rationalRoots().map(({ root, multiplicity }) => `${root}x${multiplicity}`).join(" ");
  assert.equal(show(P("(x - 1)*(x + 2)^2")), "-2x2 1x1");
  assert.equal(show(P("(x - 1/3)*(2*x + 1)")), "-1/2x1 1/3x1");
  assert.equal(show(P("x^3 - x")), "-1x1 0x1 1x1");
  assert.equal(show(P("x^5")), "0x5");
  assert.equal(show(P("x^2 - 2")), "");
  assert.equal(show(P("x^2 + 1")), "");
  assert.equal(show(P("7")), "");
  assert.equal(show(P("(6*x - 1)*(10*x + 3)*(x - 4)^3")), "-3/10x1 1/6x1 4x3");
  assert.equal(show(P("x/2 - 1/3")), "2/3x1");
  rejects(() => new Polynomial().rationalRoots(), /zero polynomial/);
});

test("realRoots finds irrational and rational roots in order", () => {
  closeAll(P("x^2 - 2").realRoots(), [-Math.SQRT2, Math.SQRT2]);
  closeAll(P("x^3 - 6*x^2 + 11*x - 6").realRoots(), [1, 2, 3]);
  closeAll(P("x^5 - x - 1").realRoots(), [1.1673039782614187]);
  closeAll(P("x^3 - x").realRoots(), [-1, 0, 1]);
  closeAll(P("x^4 - 10*x^2 + 1").realRoots(), [-3.1462643699419726, -0.3178372451957823, 0.3178372451957823, 3.1462643699419726]);
  closeAll(P("(x - 1)^3 + 5").realRoots(), [1 - Math.cbrt(5)]);
  closeAll(P("3*x - 1").realRoots(), [1 / 3]);
  closeAll(P("x^2 - 1/10000000000000000000000000000000000000000").realRoots(), [-1e-20, 1e-20], 1e-9);
  closeAll(P("x^3 - 1000000000000000000000000000000*x").realRoots(), [-1e15, 0, 1e15], 1e-9);
});

test("realRoots with no real roots or repeated roots", () => {
  assert.deepEqual(P("x^2 + 1").realRoots(), []);
  assert.deepEqual(P("x^4 + x^2 + 1").realRoots(), []);
  assert.deepEqual(P("5").realRoots(), []);
  assert.deepEqual(P("(x - 1)^7").realRoots(), [1]);
  closeAll(P("(x^2 - 2)^2*(x + 1)").realRoots(), [-Math.SQRT2, -1, Math.SQRT2]);
  rejects(() => new Polynomial().realRoots(), /zero polynomial/);
});

test("every found root really is a root (Wilkinson-style product)", () => {
  const p = P("(x - 1)*(x - 2)*(x - 3)*(x - 4)*(x - 5)*(x - 6)*(x - 7)*(x - 8)");
  assert.deepEqual(p.realRoots(), [1, 2, 3, 4, 5, 6, 7, 8]);
  const q = P("x^6 - 3*x^4 + x^2 - 1/7");
  for (const root of q.realRoots()) close(Number(q.evaluate(root).toNumber()), 0, 1e-9);
});

test("squareFree and squareFreeDecomposition", () => {
  assert.equal(P("(x - 1)^3*(x + 2)").squareFree().degree, 2);
  assert.ok(P("(x - 1)^3*(x + 2)").squareFree().gcd(P("(x - 1)*(x + 2)")).equals(P("(x - 1)*(x + 2)")));
  assert.equal(P("x^2 - 1").squareFree().toString(), "x^2 - 1");
  const parts = P("(x - 1)^3*(x + 2)*(x^2 + 1)^2").squareFreeDecomposition();
  assert.deepEqual(parts.map((x) => x.multiplicity), [1, 2, 3]);
  assert.deepEqual(parts.map((x) => x.factor.degree), [1, 2, 1]);
  assert.deepEqual(P("7").squareFreeDecomposition(), []);
});

test("roots reports exact and numeric roots with multiplicities", () => {
  const roots = P("(x - 1)^2*(x^2 - 2)^3*(2*x + 1)").roots();
  assert.deepEqual(roots.map((x) => x.multiplicity), [3, 1, 2, 3]);
  assert.deepEqual(roots.map((x) => x.exact), [false, true, true, false]);
  assert.equal(String(roots[1].value), "-1/2");
  assert.ok(roots[1].value instanceof Rational);
  assert.equal(typeof roots[0].value, "number");
  closeAll(roots.map((x) => (x.value instanceof Rational ? x.value.toNumber() : x.value)), [-Math.SQRT2, -0.5, 1, Math.SQRT2]);
  assert.deepEqual(P("x^2 + 1").roots(), []);
  rejects(() => new Polynomial().roots(), /zero polynomial/);
});

test("rationalRoots refuses coefficients with too many divisors, roots() falls back to numbers", () => {
  const many = 2n * 3n * 5n * 7n * 11n * 13n * 17n * 19n * 23n * 29n; // 2^10 divisors, so 2^20 candidates
  const p = new Polynomial([-many, 0, many]); // many * (x^2 - 1)
  rejects(() => p.rationalRoots(), /too many divisors/);
  const roots = p.roots();
  assert.deepEqual(roots.map((x) => x.exact), [false, false]);
  assert.deepEqual(roots.map((x) => x.value), [-1, 1]);
  assert.deepEqual(new Polynomial([many, 0, many]).roots(), []);
});

test("REPL :expand, :roots, :polydiv and :polygcd in float mode", () => {
  const session = createSession();
  assert.deepEqual(session.handle(":expand x (x + 1)^3").out, ["x^3 + 3*x^2 + 3*x + 1"]);
  assert.deepEqual(session.handle(":expand t (t - 1)*(t + 1)").out, ["t^2 - 1"]);
  assert.deepEqual(session.handle(":roots x x^3 + 3*x^2 - 4").out, ["-2 (multiplicity 2)", "1"]);
  assert.deepEqual(session.handle(":roots x x^2 - 2").out, ["-1.41421356237", "1.41421356237"]);
  assert.deepEqual(session.handle(":roots x 6*x^2 - x - 1").out, ["-0.333333333333", "0.5"]);
  assert.deepEqual(session.handle(":roots x x^2 + 1").out, ["no real roots"]);
  assert.deepEqual(session.handle(":polydiv x x^3 - 1, x - 1").out, ["quotient: x^2 + x + 1, remainder: 0"]);
  assert.deepEqual(session.handle(":polydiv x x^2 + 1, x").out, ["quotient: x, remainder: 1"]);
  assert.deepEqual(session.handle(":polygcd x x^3 - 1, x^2 - 1").out, ["x - 1"]);
});

test("REPL polynomial commands in exact mode print rational roots as fractions", () => {
  const session = createSession({ exact: true });
  assert.deepEqual(session.handle(":roots x 6*x^2 - x - 1").out, ["-1/3", "1/2"]);
  assert.deepEqual(session.handle(":roots x (x-1)^2*(x^2-2)^3").out, [
    "-1.41421356237 (multiplicity 3)", "1 (multiplicity 2)", "1.41421356237 (multiplicity 3)",
  ]);
  assert.deepEqual(session.handle(":expand x 0.5*x + 1/3").out, ["1/2*x + 1/3"]);
});

test("REPL polynomial commands report errors and usage", () => {
  const session = createSession();
  assert.match(session.handle(":expand x sin(x)").err[0], /^error: Not a polynomial/);
  assert.match(session.handle(":expand x y + 1").err[0], /^error: Expected a polynomial in x but found "y"/);
  assert.match(session.handle(":expand x").err[0], /^error: usage: :expand NAME EXPR/);
  assert.match(session.handle(":expand x 1, 2").err[0], /^error: usage: :expand NAME EXPR/);
  assert.match(session.handle(":polydiv x x^2").err[0], /^error: usage: :polydiv NAME A, B/);
  assert.match(session.handle(":polydiv x x^2, 0").err[0], /^error: Division by zero/);
  assert.match(session.handle(":roots x 0").err[0], /^error: The zero polynomial/);
  assert.match(session.handle(":polygcd x 1,,2").err[0], /^error: usage: :polygcd/);
  assert.deepEqual(session.handle(":expand x x + x").out, ["2*x"]);
});

test("the REPL script expands piped input and :help lists the commands", () => {
  const input = [":expand x (x - 1)*(x + 2)^2", ":roots x x^3 + 3*x^2 - 4", ":roots x x^2 +", ""].join("\n");
  const run = spawnSync(process.execPath, [REPL], { input, encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "x^3 + 3*x^2 - 4\n-2 (multiplicity 2)\n1\n");
  assert.match(run.stderr, /^error: /);
  const help = createSession().handle(":help").out[0];
  assert.match(help, /:expand NAME EXPR/);
  assert.match(help, /:polydiv NAME A, B/);
});

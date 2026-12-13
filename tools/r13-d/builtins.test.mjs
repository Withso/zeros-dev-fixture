import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  parse, calc, format, derivative, taylor, toLatex, plot, findRoot, integrate, isBuiltin, CalcError, Rational,
} from "./calc.mjs";
import { gcd } from "./rational.mjs";

const f = (src, vars = {}) => calc(src, vars);
const ex = (src, vars = {}) => calc(src, vars, {}, { exact: true }).toString();
const throwsCalc = (fn, pattern) => assert.throws(fn, (e) => e instanceof CalcError && pattern.test(e.message), String(pattern));

test("abs and sign", () => {
  assert.equal(f("abs(-3)"), 3);
  assert.equal(f("abs(3.5)"), 3.5);
  assert.equal(f("abs(0)"), 0);
  assert.equal(f("abs(x - 5)", { x: 2 }), 3);
  assert.equal(f("sign(-2.5)"), -1);
  assert.equal(f("sign(7)"), 1);
  assert.ok(Object.is(f("sign(0)"), 0));
  assert.ok(Object.is(f("sign(-0)"), 0)); // never -0
});

test("floor and ceil round toward minus and plus infinity", () => {
  assert.deepEqual([f("floor(2.7)"), f("floor(-2.5)"), f("floor(3)"), f("floor(-3)")], [2, -3, 3, -3]);
  assert.deepEqual([f("ceil(2.1)"), f("ceil(-2.5)"), f("ceil(3)"), f("ceil(-3)")], [3, -2, 3, -3]);
  assert.ok(Object.is(f("ceil(-0.5)"), 0)); // would be -0 without normalization
});

test("round sends halves away from zero", () => {
  assert.deepEqual([f("round(2.5)"), f("round(-2.5)"), f("round(2.4)"), f("round(-2.6)"), f("round(0.5)"), f("round(-0.5)")], [3, -3, 2, -3, 1, -1]);
  assert.ok(Object.is(f("round(-0.2)"), 0));
});

test("mod has the sign of the divisor", () => {
  assert.deepEqual([f("mod(7, 3)"), f("mod(-1, 3)"), f("mod(5, -3)"), f("mod(-7, -3)"), f("mod(6, 3)")], [1, 2, -1, -1, 0]);
  assert.equal(f("mod(5.5, 2)"), 1.5);
  assert.ok(Object.is(f("mod(-6, 3)"), 0));
  throwsCalc(() => f("mod(1, 0)"), /Division by zero/);
});

test("gcd and lcm of two or more integers", () => {
  assert.deepEqual([f("gcd(12, 18)"), f("gcd(12, 18, 8)"), f("gcd(-12, 18)"), f("gcd(0, 5)"), f("gcd(0, 0)"), f("gcd(7, 13)")], [6, 2, 6, 5, 0, 1]);
  assert.deepEqual([f("lcm(4, 6)"), f("lcm(4, 6, 10)"), f("lcm(-4, 6)"), f("lcm(0, 5)"), f("lcm(7, 13)")], [12, 60, 12, 0, 91]);
  assert.equal(f("gcd(2^40, 6^20)"), 2 ** 20);
  throwsCalc(() => f("gcd(2.5, 3)"), /gcd expects integers but got 2.5/);
  throwsCalc(() => f("lcm(4, 1.5)"), /lcm expects integers/);
  throwsCalc(() => f("lcm(2^1000, 3^600)"), /lcm result is too large/);
});

test("fact", () => {
  assert.deepEqual([f("fact(0)"), f("fact(1)"), f("fact(5)"), f("fact(10)"), f("fact(20)")], [1, 1, 120, 3628800, 2432902008176640000]);
  assert.ok(Number.isFinite(f("fact(170)")));
  throwsCalc(() => f("fact(171)"), /fact result is too large/);
  throwsCalc(() => f("fact(-1)"), /fact expects a non-negative integer but got -1/);
  throwsCalc(() => f("fact(2.5)"), /fact expects integers/);
  throwsCalc(() => f("fact(100000)"), /too large/);
});

test("choose (binomial coefficients)", () => {
  assert.deepEqual([f("choose(5, 2)"), f("choose(5, 0)"), f("choose(5, 5)"), f("choose(0, 0)"), f("choose(52, 5)")], [10, 1, 1, 1, 2598960]);
  assert.equal(f("choose(30, 10)"), f("choose(30, 20)")); // symmetry
  assert.equal(f("choose(5, 7)"), 0);
  assert.equal(f("choose(5, -1)"), 0);
  assert.equal(f("choose(40, 20)"), 137846528820);
  throwsCalc(() => f("choose(-3, 2)"), /choose expects a non-negative n/);
  throwsCalc(() => f("choose(5, 1.5)"), /choose expects integers/);
  throwsCalc(() => f("choose(5000, 2500)"), /choose result is too large/);
  throwsCalc(() => f("choose(6000, 2)"), /too large/);
});

test("argument counts are checked and the names are built-ins", () => {
  throwsCalc(() => f("abs()"), /abs expects 1 argument but got 0/);
  throwsCalc(() => f("floor(1, 2)"), /floor expects 1 argument but got 2/);
  throwsCalc(() => f("mod(1)"), /mod expects 2 arguments but got 1/);
  throwsCalc(() => f("gcd(4)"), /gcd expects at least 2 arguments but got 1/);
  throwsCalc(() => f("lcm(4)"), /lcm expects at least 2 arguments but got 1/);
  throwsCalc(() => f("choose(5)"), /choose expects 2 arguments but got 1/);
  throwsCalc(() => f("fact(1, 2)"), /fact expects 1 argument but got 2/);
  for (const name of ["abs", "sign", "floor", "ceil", "round", "mod", "gcd", "lcm", "fact", "choose"]) {
    assert.ok(isBuiltin(name), name);
    throwsCalc(() => f(`${name}(x) = x`), /Cannot redefine built-in function/);
  }
});

test("exact mode: abs, sign, floor, ceil and round on fractions", () => {
  assert.deepEqual(["abs(-1/3)", "sign(-1/3)", "sign(0)", "floor(-7/2)", "ceil(-7/2)", "floor(7/2)", "ceil(7/2)"].map((s) => ex(s)), ["1/3", "-1", "0", "-4", "-3", "3", "4"]);
  assert.deepEqual(["round(5/2)", "round(-5/2)", "round(7/3)", "round(-7/3)", "round(1/2)", "round(-1/2)", "round(0.4)"].map((s) => ex(s)), ["3", "-3", "2", "-2", "1", "-1", "0"]);
});

test("exact mode: mod on fractions", () => {
  assert.deepEqual(["mod(7/2, 1)", "mod(-1/3, 1)", "mod(5, -3)", "mod(1/2, 1/3)", "mod(-7, 3)"].map((s) => ex(s)), ["1/2", "2/3", "-1", "1/6", "2"]);
  throwsCalc(() => ex("mod(1, 0)"), /Division by zero/);
  throwsCalc(() => ex("mod(1, 1 - 1)"), /Division by zero/);
});

test("exact mode: big integers stay exact", () => {
  assert.equal(ex("fact(25)"), "15511210043330985984000000");
  assert.equal(ex("choose(100, 50)"), "100891344545564193334812497256");
  assert.equal(ex("gcd(2^100, 6^50)"), "1125899906842624"); // 2^50
  assert.equal(ex("lcm(2^70, 3^40)"), (2n ** 70n * 3n ** 40n).toString());
  assert.equal(ex("fact(171)").length, 310);
  assert.equal(ex("fact(20)/fact(18)"), "380");
  assert.equal(ex("choose(60, 30)/choose(59, 29)"), "2");
});

test("exact mode: integer-only functions reject fractions and out-of-range arguments", () => {
  throwsCalc(() => ex("gcd(1/2, 3)"), /gcd expects integers but got 1\/2/);
  throwsCalc(() => ex("lcm(2, 1/3)"), /lcm expects integers/);
  throwsCalc(() => ex("fact(5/2)"), /fact expects integers but got 5\/2/);
  throwsCalc(() => ex("fact(-1)"), /non-negative/);
  throwsCalc(() => ex("choose(5, 1/2)"), /choose expects integers/);
  throwsCalc(() => ex("fact(5001)"), /too large/);
});

test("float and exact mode agree on 400 random integer inputs", () => {
  let seed = 99;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  for (let i = 0; i < 400; i++) {
    const [a, b] = [int(-40, 40), int(-40, 40)];
    const vars = { a, b };
    // choose(n, k) with n <= 40 stays below 2^53, so the double is exact too.
    const checks = ["abs(a)", "sign(a)", "floor(a)", "ceil(a)", "round(a)", "gcd(a, b)", "lcm(a, b)", "choose(abs(a), abs(b))"];
    if (b !== 0) checks.push("mod(a, b)");
    for (const src of checks) {
      assert.equal(String(f(src, vars)), ex(src, vars), `${src} with a=${a}, b=${b}`);
    }
    const n = int(0, 15);
    assert.equal(String(f("fact(n)", { n })), ex("fact(n)", { n }));
  }
});

test("rational helpers: abs, floor, ceil, round and gcd", () => {
  const r = (n, d = 1n) => new Rational(n, d);
  assert.deepEqual([r(-7n, 2n).abs(), r(7n, 2n).abs()].map(String), ["7/2", "7/2"]);
  assert.deepEqual([r(-7n, 2n), r(7n, 2n), r(-3n), r(0n)].map((x) => String(x.floor())), ["-4", "3", "-3", "0"]);
  assert.deepEqual([r(-7n, 2n), r(7n, 2n), r(-3n), r(1n, 100n)].map((x) => String(x.ceil())), ["-3", "4", "-3", "1"]);
  assert.deepEqual([r(5n, 2n), r(-5n, 2n), r(7n, 3n), r(-1n, 3n)].map((x) => String(x.round())), ["3", "-3", "2", "0"]);
  assert.equal(gcd(12n, -18n), 6n);
  assert.equal(gcd(0n, 0n), 0n);
});

test("user-defined functions can use the new built-ins", () => {
  const funcs = {};
  calc("pairs(n) = choose(n, 2)", {}, funcs);
  calc("dist(a, b) = abs(a - b)", {}, funcs);
  assert.equal(calc("pairs(10)", {}, funcs), 45);
  assert.equal(calc("dist(3, 10) + dist(10, 3)", {}, funcs), 14);
  assert.equal(calc("pairs(10)", {}, funcs, { exact: true }).toString(), "45");
});

test("derivative of abs is sign; the other new functions cannot be differentiated", () => {
  assert.equal(format(derivative("abs(x)")), "sign(x)");
  assert.equal(format(derivative("abs(x^2 - 1)")), "2*x*sign(x^2 - 1)");
  assert.equal(format(derivative("abs(y)")), "0");
  for (const src of ["floor(x)", "ceil(x)", "round(x)", "sign(x)", "mod(x, 3)", "gcd(x, 4)", "fact(x)", "choose(x, 2)"]) {
    assert.throws(() => derivative(src), (e) => e instanceof CalcError && /Cannot differentiate a call to/.test(e.message), src);
  }
  for (const [x, expected] of [[2, 4], [0.5, -1], [-3, -6]]) {
    assert.equal(calc(format(derivative("abs(x^2 - 1)")), { x }), expected);
  }
});

test("numeric tools work with the new functions", () => {
  assert.equal(integrate("abs(x)", "x", -1, 1), 1);
  assert.ok(Math.abs(integrate("abs(x - 1)", "x", 0, 3) - 2.5) < 1e-9); // a kink is fine
  assert.ok(Math.abs(integrate("abs(sin(x))", "x", 0, 2 * Math.PI) - 4) < 1e-8);
  assert.throws(() => integrate("floor(x)", "x", 0, 4), CalcError); // a jump is reported, not integrated wrongly
  assert.equal(findRoot("abs(x) - 2", { guess: 1 }), 2);
  assert.equal(findRoot("abs(x) - 2", { guess: -1 }), -2);
  assert.equal(format(taylor("abs(x)", { point: 2, order: 1 })), "2 + (x - 2)");
  assert.throws(() => taylor("abs(x)", { point: 2, order: 2 }), /Cannot differentiate a call to "sign"/);
  assert.deepEqual(plot("abs(x)", { from: -2, to: 2, width: 5, height: 3 }).split("\n"), ["2 * | *", "   *|* ", "0 --*--", "  -2  2"]);
});

test("format round-trips expressions that use the new functions", () => {
  for (const src of ["abs(x - 1)*2", "choose(n, 2)^2", "gcd(a, b, c) + lcm(a, b)", "floor(x/2) - ceil(x/3)", "mod(a, 7)*round(x)", "fact(n)/(fact(k)*fact(n - k))"]) {
    assert.deepEqual(parse(format(parse(src))), parse(src), src);
  }
});

test("LaTeX notation for the new functions", () => {
  const cases = {
    "abs(x - 1)": "\\left|x - 1\\right|",
    "floor(x/2)": "\\left\\lfloor \\frac{x}{2}\\right\\rfloor",
    "ceil(x)": "\\left\\lceil x\\right\\rceil",
    "fact(n)": "n!",
    "fact(5)": "5!",
    "fact(n+1)": "\\left(n + 1\\right)!",
    "fact(n)^2": "\\left(n!\\right)^{2}",
    "fact(n)/(fact(k)*fact(n-k))": "\\frac{n!}{k! \\left(n - k\\right)!}",
    "choose(n, k)": "\\binom{n}{k}",
    "choose(n, 2)^2": "\\binom{n}{2}^{2}",
    "gcd(a, b, c)": "\\gcd\\left(a, b, c\\right)",
    "lcm(a, b)": "\\operatorname{lcm}\\left(a, b\\right)",
    "round(x)": "\\operatorname{round}\\left(x\\right)",
    "sign(x)": "\\operatorname{sign}\\left(x\\right)",
    "mod(a, 7)": "\\operatorname{mod}\\left(a, 7\\right)",
    "2*abs(x)": "2\\left|x\\right|",
    "abs(x)^2": "\\left|x\\right|^{2}",
    "-abs(x)": "-\\left|x\\right|",
  };
  for (const [src, expected] of Object.entries(cases)) assert.equal(toLatex(src), expected, src);
  // Wrong arities fall back to the generic notation instead of throwing.
  assert.equal(toLatex("abs(a, b)"), "\\mathrm{abs}\\left(a, b\\right)");
  assert.equal(toLatex("choose(n)"), "\\mathrm{choose}\\left(n\\right)");
});

// ---- REPL, driven through a child process

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));

function run(input, args = []) {
  const result = spawnSync(process.execPath, [REPL, ...args], {
    input: input.join("\n") + "\n",
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(result.error, undefined, "child process failed to run");
  return result;
}

test("repl evaluates the new functions in floating-point and exact mode", () => {
  const lines = ["gcd(12, 18)", "lcm(4, 6)", "fact(5)", "choose(52, 5)", "abs(-7/2)", "floor(-7/2)", "round(5/2)", "mod(-1, 3)", "sign(-4)"];
  const floats = run(lines);
  assert.equal(floats.stdout, "6\n12\n120\n2598960\n3.5\n-4\n3\n2\n-1\n");
  assert.equal(floats.stderr, "");
  const exact = run([...lines, "fact(30)", "choose(100, 50)"], ["--exact"]);
  assert.equal(exact.stdout, "6\n12\n120\n2598960\n7/2\n-4\n3\n2\n-1\n265252859812191058636308480000000\n100891344545564193334812497256\n");
});

test("repl reports errors from the new functions and works with :diff, :latex and :plot", () => {
  const r = run(["fact(171)", "gcd(1.5, 2)", "mod(1, 0)", "choose(5)", ":diff x abs(x)", ":latex choose(n, k)", ":plot x [-2, 2] abs(x)"]);
  const lines = r.stdout.split("\n");
  assert.equal(lines[0], "sign(x)");
  assert.equal(lines[1], "\\binom{n}{k}");
  assert.ok(lines.slice(2).join("\n").includes("*"));
  const errs = r.stderr.trim().split("\n");
  assert.equal(errs.length, 4);
  assert.match(errs[0], /fact result is too large/);
  assert.match(errs[1], /gcd expects integers but got 1.5/);
  assert.match(errs[2], /Division by zero/);
  assert.match(errs[3], /choose expects 2 arguments but got 1/);
});

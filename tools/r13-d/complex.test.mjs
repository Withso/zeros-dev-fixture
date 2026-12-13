import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Complex, Rational, CalcError } from "./calc.mjs";
import * as direct from "./complex.mjs";
import { createSession } from "./repl.mjs";

const REPL = fileURLToPath(new URL("./repl.mjs", import.meta.url));
const r = (n, d = 1n) => new Rational(BigInt(n), BigInt(d));
const z = (re, im) => new Complex(re, im);
const show = (src, vars) => Complex.parse(src, vars).toString();
const rejects = (fn, pattern) => assert.throws(fn, (e) => e instanceof CalcError && pattern.test(e.message));
const close = (a, b, tolerance = 1e-12) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

test("the facade exports Complex", () => {
  assert.equal(Complex, direct.Complex);
  assert.equal(direct.I.toString(), "i");
});

test("the constructor takes numbers, BigInts and Rationals and is immutable", () => {
  const a = new Complex(1, 2n);
  assert.equal(a.toString(), "1 + 2i");
  assert.equal(new Complex(r(1, 2), 0.25).toString(), "1/2 + 1/4*i");
  assert.equal(new Complex().toString(), "0");
  assert.equal(new Complex(5).toString(), "5");
  assert.equal(Object.isFrozen(a), true);
  assert.ok(a.re instanceof Rational && a.im instanceof Rational);
  assert.throws(() => new Complex("1"), TypeError);
  assert.throws(() => new Complex(1, null), TypeError);
  rejects(() => new Complex(NaN), /real part must be finite/);
  rejects(() => new Complex(0, Infinity), /imaginary part must be finite/);
});

test("toString covers the signs and the fraction forms", () => {
  assert.equal(z(3, 4).toString(), "3 + 4i");
  assert.equal(z(3, -4).toString(), "3 - 4i");
  assert.equal(z(0, 4).toString(), "4i");
  assert.equal(z(0, -4).toString(), "-4i");
  assert.equal(z(0, 1).toString(), "i");
  assert.equal(z(0, -1).toString(), "-i");
  assert.equal(z(2, 1).toString(), "2 + i");
  assert.equal(z(2, -1).toString(), "2 - i");
  assert.equal(z(-2, 0).toString(), "-2");
  assert.equal(z(r(1, 2), r(-3, 4)).toString(), "1/2 - 3/4*i");
  assert.equal(z(0, r(1, 3)).toString(), "1/3*i");
});

test("toString parses back to the same value", () => {
  for (const value of [z(3, 4), z(0, -1), z(r(1, 2), r(-3, 4)), z(-7, 0), z(0, r(5, 3)), z(0, 0), z(1, 1)]) {
    assert.ok(Complex.parse(value.toString()).equals(value), value.toString());
  }
});

test("add, sub, neg, conj and equals", () => {
  assert.equal(z(1, 2).add(z(3, -5)).toString(), "4 - 3i");
  assert.equal(z(1, 2).sub(z(3, -5)).toString(), "-2 + 7i");
  assert.equal(z(1, 2).neg().toString(), "-1 - 2i");
  assert.equal(z(1, 2).conj().toString(), "1 - 2i");
  assert.equal(z(1, 2).add(5).toString(), "6 + 2i");
  assert.equal(z(1, 2).equals(z(1, 2)), true);
  assert.equal(z(1, 2).equals(z(1, 3)), false);
  assert.equal(z(4, 0).equals(4), true);
  assert.equal(z(1, 2).add(z(1, 2).neg()).isZero(), true);
});

test("mul, div and inverse are exact", () => {
  assert.equal(z(1, 2).mul(z(3, -1)).toString(), "5 + 5i");
  assert.equal(z(0, 1).mul(z(0, 1)).toString(), "-1");
  assert.equal(z(1, 1).mul(z(1, -1)).toString(), "2");
  assert.equal(z(1, 1).div(z(1, -1)).toString(), "i");
  assert.equal(z(1, 1).inverse().toString(), "1/2 - 1/2*i");
  assert.equal(z(3, 4).div(2).toString(), "3/2 + 2i");
  assert.equal(z(7, -3).div(z(7, -3)).toString(), "1");
  rejects(() => z(0, 0).inverse(), /Division by zero/);
  rejects(() => z(1, 1).div(0), /Division by zero/);
});

test("field laws hold on random exact values", () => {
  let state = 7;
  const next = () => (state = (state * 1103515245 + 12345) % 2147483648);
  const random = () => z(r((next() % 21) - 10, 1 + (next() % 6)), r((next() % 21) - 10, 1 + (next() % 6)));
  for (let i = 0; i < 80; i++) {
    const [a, b, c] = [random(), random(), random()];
    assert.ok(a.mul(b).equals(b.mul(a)));
    assert.ok(a.add(b).mul(c).equals(a.mul(c).add(b.mul(c))));
    assert.ok(a.mul(b).mul(c).equals(a.mul(b.mul(c))));
    if (!b.isZero()) assert.ok(a.div(b).mul(b).equals(a));
    assert.ok(a.mul(a.conj()).equals(new Complex(a.norm())));
    assert.ok(a.mul(b).conj().equals(a.conj().mul(b.conj())));
  }
});

test("pow: integer powers, negative powers and the powers of i", () => {
  assert.equal(z(1, 1).pow(8).toString(), "16");
  assert.equal(z(1, 1).pow(2).toString(), "2i");
  assert.equal(z(1, 1).pow(-2).toString(), "-1/2*i");
  assert.equal(z(1, 2).pow(0).toString(), "1");
  assert.equal(z(1, 2).pow(1).toString(), "1 + 2i");
  const i = z(0, 1);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => i.pow(n).toString()), ["1", "i", "-1", "-i", "1", "i"]);
  assert.equal(i.pow(-1).toString(), "-i");
  assert.equal(z(1, 1).pow(100).re.toString(), String(-(2n ** 50n)));
  assert.ok(z(3, 4).pow(5).mul(z(3, 4).pow(-5)).equals(1));
  rejects(() => z(1, 1).pow(1.5), /whole number/);
  rejects(() => z(1, 1).pow(1001), /out of range/);
  rejects(() => z(0, 0).pow(-1), /Division by zero/);
});

test("norm is exact and abs, arg and polar are numbers", () => {
  assert.equal(z(3, 4).norm().toString(), "25");
  assert.equal(z(r(1, 2), r(1, 3)).norm().toString(), "13/36");
  assert.equal(z(3, 4).abs(), 5);
  close(z(1, 1).abs(), Math.SQRT2);
  close(z(3, 4).arg(), Math.atan2(4, 3));
  close(z(0, 1).arg(), Math.PI / 2);
  assert.equal(z(1, 0).arg(), 0);
  assert.equal(z(-1, 0).arg(), Math.PI);
  assert.equal(z(0, 0).arg(), 0);
  assert.deepEqual(z(0, 2).polar(), { r: 2, theta: Math.PI / 2 });
  assert.deepEqual(z(r(1, 2), r(-3, 4)).toNumbers(), { re: 0.5, im: -0.75 });
});

test("sqrt is exact when it can be and throws otherwise", () => {
  assert.equal(z(-4, 0).sqrt().toString(), "2i");
  assert.equal(z(-1, 0).sqrt().toString(), "i");
  assert.equal(z(4, 0).sqrt().toString(), "2");
  assert.equal(z(3, 4).sqrt().toString(), "2 + i");
  assert.equal(z(3, -4).sqrt().toString(), "2 - i");
  assert.equal(z(-3, -4).sqrt().toString(), "1 - 2i");
  assert.equal(z(r(1, 4), 0).sqrt().toString(), "1/2");
  assert.equal(z(0, 0).sqrt().toString(), "0");
  assert.equal(z(5, 12).sqrt().toString(), "3 + 2i");
  for (const w of [z(3, 4), z(-3, -4), z(-4, 0), z(5, 12), z(-5, 12), z(r(7, 4), r(6, 4))]) {
    try {
      const root = w.sqrt();
      assert.ok(root.mul(root).equals(w), String(w));
      assert.ok(root.re.sign >= 0, String(w));
    } catch (e) {
      assert.ok(e instanceof CalcError);
    }
  }
  rejects(() => z(2, 0).sqrt(), /The square root of 2 is not exact/);
  rejects(() => z(0, 1).sqrt(), /The square root of i is not exact/);
});

test("parse handles precedence, shorthand and exact decimals", () => {
  assert.equal(show("(1 + 2i)*(3 - i)"), "5 + 5i");
  assert.equal(show("1 + 2*3i"), "1 + 6i");
  assert.equal(show("2.5i"), "5/2*i");
  assert.equal(show("3i^2"), "-9");
  assert.equal(show("2*i^2"), "-2");
  assert.equal(show("-i"), "-i");
  assert.equal(show("1/2 + i/3"), "1/2 + 1/3*i");
  assert.equal(show("0.1 + 0.2i"), "1/10 + 1/5*i");
  assert.equal(show("(1+i)^8 / 16"), "1");
  assert.equal(show("i*i*i*i"), "1");
  assert.equal(show("5"), "5");
});

test("shorthand only applies to a whole number glued to i", () => {
  assert.equal(show("x2i", { x2i: 3 }), "3");
  assert.equal(show("2*i2", { i2: 5 }), "10");
  assert.equal(show("3i", {}), "3i");
  assert.equal(show("1e2i"), "100i");
  assert.equal(show(".5i"), "1/2*i");
  rejects(() => Complex.parse("2in"), /Malformed number/);
});

test("parse reads variables of every number type", () => {
  assert.equal(show("a + b*i", { a: 1, b: r(1, 2) }), "1 + 1/2*i");
  assert.equal(show("z*z", { z: z(0, 1) }), "-1");
  assert.equal(show("n", { n: 5n }), "5");
  assert.equal(show("0.1 + x", { x: 0.2 }), "3/10");
  rejects(() => Complex.parse("y"), /Unknown variable "y"/);
  rejects(() => Complex.parse("v", { v: "text" }), /Variable "v" is not a number/);
  rejects(() => Complex.parse("v", { v: NaN }), /must be finite/);
  rejects(() => Complex.parse("toString"), /Unknown variable "toString"/);
});

test("the functions re, im, conj, norm, abs and sqrt", () => {
  assert.equal(show("re(2 + 3i)"), "2");
  assert.equal(show("im(2 + 3i)"), "3");
  assert.equal(show("conj(1/2 - 3/4*i)"), "1/2 + 3/4*i");
  assert.equal(show("norm(1 + i)"), "2");
  assert.equal(show("abs(3 + 4i)"), "5");
  assert.equal(show("abs(5/13 + 12/13*i)"), "1");
  assert.equal(show("sqrt(-4)"), "2i");
  assert.equal(show("sqrt(3 + 4i)"), "2 + i");
  assert.equal(show("sqrt(3 + 4i)^2"), "3 + 4i");
  assert.equal(show("re(z)*im(z)", { z: z(3, 4) }), "12");
  rejects(() => Complex.parse("abs(1 + i)"), /abs\(1 \+ i\) is irrational/);
  rejects(() => Complex.parse("sqrt(2)"), /not exact/);
  rejects(() => Complex.parse("sin(1)"), /Unknown function "sin"/);
  rejects(() => Complex.parse("re(1, 2)"), /re expects 1 argument but got 2/);
  rejects(() => Complex.parse("hasOwnProperty(1)"), /Unknown function/);
});

test("parse rejects bad exponents, definitions and syntax errors", () => {
  rejects(() => Complex.parse("(1 + i)^i"), /An exponent must be real but got i/);
  rejects(() => Complex.parse("2^0.5"), /whole number/);
  rejects(() => Complex.parse("2^(1/2)"), /whole number but got 1\/2/);
  rejects(() => Complex.parse("(1 + i)^2000"), /out of range/);
  rejects(() => Complex.parse("(1 + i)^-2000"), /out of range/);
  rejects(() => Complex.parse("1/0"), /Division by zero/);
  rejects(() => Complex.parse("1/(i*i + 1)"), /Division by zero/);
  rejects(() => Complex.parse("f(x) = x"), /not a definition/);
  rejects(() => Complex.parse("1 +"), /Unexpected/);
  assert.equal(show("(1 + i)^-2"), "-1/2*i");
});

test("Euler-style identities", () => {
  assert.equal(show("(1 + 2i)^2 - 2*(1 + 2i) + 5"), "0"); // 1 + 2i is a root of x^2 - 2x + 5
  assert.equal(show("(x - (1 + 2i))*(x - (1 - 2i))", { x: 3 }), "8");
  assert.equal(show("(1 + i)*(1 - i)*(2 + i)*(2 - i)"), "10");
  assert.equal(show("norm((3 + 4i)*(5 - 12i))"), "4225");
  assert.equal(show("abs((3 + 4i)*(5 - 12i))"), "65");
  const roots = [z(1, 0), z(-1, 0), z(0, 1), z(0, -1)];
  for (const w of roots) assert.equal(w.pow(4).toString(), "1");
});

test("REPL :complex and :polar in float mode", () => {
  const session = createSession();
  assert.deepEqual(session.handle(":complex (1 + 2i)*(3 - i)").out, ["5 + 5i"]);
  assert.deepEqual(session.handle(":complex sqrt(-4)").out, ["2i"]);
  assert.deepEqual(session.handle(":complex 1/(1 + i)").out, ["1/2 - 1/2*i"]);
  session.handle(":set k 2");
  assert.deepEqual(session.handle(":complex 3i^2 + k").out, ["-7"]);
  assert.deepEqual(session.handle(":polar 3 + 4i").out, ["r = 5, theta = 0.927295218002 rad = 53.1301023542 deg"]);
  assert.deepEqual(session.handle(":polar 1 + i").out, ["r = 1.41421356237, theta = 0.785398163397 rad = 45 deg"]);
  assert.deepEqual(session.handle(":polar -1").out, ["r = 1, theta = 3.14159265359 rad = 180 deg"]);
  assert.deepEqual(session.handle(":polar -2i").out, ["r = 2, theta = -1.57079632679 rad = -90 deg"]);
});

test("REPL :complex in exact mode and with variables", () => {
  const session = createSession({ exact: true });
  session.handle(":set w 1/2");
  assert.deepEqual(session.handle(":complex w + w*i").out, ["1/2 + 1/2*i"]);
  assert.deepEqual(session.handle(":complex (1 + i)^8").out, ["16"]);
  assert.deepEqual(session.handle(":polar 0").out, ["r = 0, theta = 0 rad = 0 deg"]);
});

test("REPL complex commands report errors and usage", () => {
  const session = createSession();
  assert.match(session.handle(":complex x").err[0], /^error: Unknown variable "x"/);
  assert.match(session.handle(":complex sqrt(2)").err[0], /^error: The square root of 2 is not exact/);
  assert.match(session.handle(":complex 1/0").err[0], /^error: Division by zero/);
  assert.match(session.handle(":complex 1 +").err[0], /^error: /);
  assert.match(session.handle(":complex").err[0], /^error: usage: :complex EXPR/);
  assert.match(session.handle(":polar").err[0], /^error: usage: :polar EXPR/);
  assert.deepEqual(session.handle(":complex i*i").out, ["-1"]);
});

test("the REPL script evaluates piped complex input and :help lists the commands", () => {
  const input = [":complex (2 + 3i)*(2 - 3i)", ":complex sqrt(3 + 4i)", ":polar 3 + 4i", ":complex 1/0", ""].join("\n");
  const run = spawnSync(process.execPath, [REPL], { input, encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "13\n2 + i\nr = 5, theta = 0.927295218002 rad = 53.1301023542 deg\n");
  assert.equal(run.stderr, "error: Division by zero\n");
  const help = createSession().handle(":help").out[0];
  assert.match(help, /:complex EXPR/);
  assert.match(help, /:polar EXPR/);
});

test("Complex.from and Complex.parse accept ready-made values and ASTs", async () => {
  const { parse } = await import("./calc.mjs");
  const value = z(1, 2);
  assert.equal(Complex.from(value), value);
  assert.equal(Complex.from(3).toString(), "3");
  assert.equal(Complex.from(r(1, 2)).toString(), "1/2");
  assert.equal(Complex.parse(parse("(1 + i)^2", { exact: true })).toString(), "2i");
  assert.equal(Complex.parse("  1 + i  ").toString(), "1 + i");
});

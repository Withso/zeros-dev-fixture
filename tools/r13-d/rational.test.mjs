import { test } from "node:test";
import assert from "node:assert/strict";
import { Rational, MAX_EXPONENT } from "./rational.mjs";

const r = (n, d = 1n) => new Rational(n, d);
const show = (x) => x.toString();

test("constructor reduces to lowest terms, keeps the denominator positive and validates its arguments", () => {
  const a = r(2n, -4n);
  assert.equal(a.num, -1n);
  assert.equal(a.den, 2n);
  assert.equal(show(r(6n, 3n)), "2");
  assert.equal(show(r(0n, -5n)), "0");
  assert.equal(r(0n, -5n).den, 1n);
  assert.ok(Object.isFrozen(a));
  // Invalid arguments
  assert.throws(() => r(1n, 0n), RangeError);
  assert.throws(() => new Rational(1, 2), TypeError);
  assert.throws(() => new Rational("1"), TypeError);
});

test("from() converts BigInts, integers, decimals and Rationals, and rejects anything else", () => {
  assert.equal(show(Rational.from(5n)), "5");
  assert.equal(show(Rational.from(7)), "7");
  assert.equal(show(Rational.from(0.1)), "1/10");
  assert.equal(show(Rational.from(-2.5)), "-5/2");
  assert.equal(show(Rational.from(1e21)), "1000000000000000000000");
  assert.equal(show(Rational.from(1e-7)), "1/10000000");
  const x = r(1n, 3n);
  assert.equal(Rational.from(x), x);
  // Rejected inputs
  assert.throws(() => Rational.from(NaN), RangeError);
  assert.throws(() => Rational.from(Infinity), RangeError);
  for (const bad of ["1", null, undefined, {}, true]) {
    assert.throws(() => Rational.from(bad), TypeError);
  }
});

test("parse() reads decimal text exactly", () => {
  const cases = {
    "3.5": "7/2",
    ".25": "1/4",
    "7.": "7",
    "-0.5": "-1/2",
    "+2": "2",
    "1e3": "1000",
    "2.5E-2": "1/40",
    "0.12345678901234567890123": "12345678901234567890123/100000000000000000000000",
    "  4  ": "4",
  };
  for (const [text, expected] of Object.entries(cases)) {
    assert.equal(show(Rational.parse(text)), expected, text);
  }
  for (const bad of ["", ".", "abc", "1.2.3", "e5", "1e", "--1"]) {
    assert.throws(() => Rational.parse(bad), SyntaxError, JSON.stringify(bad));
  }
  assert.throws(() => Rational.parse(`1e${MAX_EXPONENT + 1}`), RangeError);
  assert.throws(() => Rational.parse(5), TypeError);
});

test("add, sub, mul and div are exact; dividing by zero throws RangeError", () => {
  assert.equal(show(r(1n, 3n).add(r(1n, 6n))), "1/2");
  assert.equal(show(r(1n, 2n).sub(r(1n, 3n))), "1/6");
  assert.equal(show(r(2n, 3n).mul(r(3n, 4n))), "1/2");
  assert.equal(show(r(1n, 2n).div(r(3n, 4n))), "2/3");
  assert.equal(show(Rational.parse("0.1").add(Rational.parse("0.2"))), "3/10");
  assert.equal(show(r(1n, 3n).mul(3n)), "1");
  assert.equal(show(r(1n, 2n).div(r(-1n, 4n))), "-2");
  // Division by zero
  assert.throws(() => r(1n).div(r(0n)), RangeError);
  assert.throws(() => r(1n, 2n).div(0), RangeError);
  assert.equal(show(r(0n).div(r(5n))), "0");
});

test("pow handles positive, zero and negative integer exponents", () => {
  assert.equal(show(r(2n).pow(10n)), "1024");
  assert.equal(show(r(2n, 3n).pow(3)), "8/27");
  assert.equal(show(r(-2n).pow(3)), "-8");
  assert.equal(show(r(5n, 7n).pow(0)), "1");
  assert.equal(show(r(2n).pow(-3)), "1/8");
  assert.equal(show(r(-2n, 3n).pow(-2)), "9/4");
  assert.throws(() => r(0n).pow(-1), RangeError);
  assert.throws(() => r(2n).pow(r(1n, 2n)), RangeError);
  assert.throws(() => r(2n).pow(MAX_EXPONENT + 1), RangeError);
});

test("compare, equals, sign and isInteger", () => {
  assert.equal(r(1n, 2n).compare(r(2n, 3n)), -1);
  assert.equal(r(2n, 3n).compare(r(1n, 2n)), 1);
  assert.equal(r(2n, 4n).compare(r(1n, 2n)), 0);
  assert.equal(r(-1n, 2n).compare(r(1n, 3n)), -1);
  assert.ok(r(1n, 3n).equals(Rational.parse("0.5").sub(r(1n, 6n))));
  assert.ok(!r(1n, 3n).equals(0.333));
  assert.deepEqual([r(-3n, 4n).sign, r(0n).sign, r(3n, 4n).sign], [-1, 0, 1]);
  assert.ok(r(4n, 2n).isInteger());
  assert.ok(!r(1n, 2n).isInteger());
});

test("toString and toNumber", () => {
  assert.equal(show(r(-7n, 2n)), "-7/2");
  assert.equal(show(r(3n)), "3");
  assert.equal(r(1n, 3n).toNumber(), 1 / 3);
  assert.equal(r(-7n, 2n).toNumber(), -3.5);
  const huge = 10n ** 400n;
  assert.ok(Math.abs(r(huge * 10n + 1n, huge).toNumber() - 10) < 1e-9);
  assert.ok(Math.abs(r(-(huge * 10n + 1n), huge).toNumber() + 10) < 1e-9);
  assert.equal(r(huge).toNumber(), Infinity);
});

test("sqrt returns exact roots, null for irrational ones, and rejects negatives", () => {
  assert.equal(show(r(9n, 4n).sqrt()), "3/2");
  assert.equal(show(r(0n).sqrt()), "0");
  assert.equal(show(r(1n).sqrt()), "1");
  assert.equal(show(r(10n ** 40n).sqrt()), "100000000000000000000");
  assert.equal(r(2n).sqrt(), null);
  assert.equal(r(1n, 2n).sqrt(), null);
  assert.equal(r(8n, 9n).sqrt(), null);
  assert.throws(() => r(-4n).sqrt(), RangeError);
});

test("approximate recognizes simple fractions, including negative ones, integers and zero", () => {
  const cases = [
    [0.5, "1/2"], [0.1, "1/10"], [1 / 3, "1/3"], [0.16666666666666666, "1/6"], [-2.75, "-11/4"],
    [7, "7"], [0, "0"], [-0.125, "-1/8"], [1 / 120, "1/120"], [22 / 7, "22/7"], [1e15, "1000000000000000"],
  ];
  for (const [value, expected] of cases) {
    assert.equal(show(Rational.approximate(value)), expected, String(value));
  }
});

test("approximate gives up on irrationals and on denominators above the limit", () => {
  for (const value of [Math.PI, Math.E, Math.SQRT2, Math.log(2)]) {
    assert.equal(Rational.approximate(value), null, String(value));
  }
  assert.equal(Rational.approximate(1 / 7, { maxDenominator: 5 }), null);
  assert.equal(show(Rational.approximate(1 / 7, { maxDenominator: 10 })), "1/7");
  assert.equal(Rational.approximate(0.0001, { maxDenominator: 10 }), null);
});

test("approximate honours the tolerance and validates its arguments", () => {
  assert.equal(show(Rational.approximate(0.333, { tolerance: 1e-2 })), "1/3");
  assert.equal(show(Rational.approximate(0.333)), "333/1000"); // a genuine fraction with a small denominator
  assert.throws(() => Rational.approximate(NaN), RangeError);
  assert.throws(() => Rational.approximate(Infinity), RangeError);
  assert.throws(() => Rational.approximate("0.5"), TypeError);
  assert.throws(() => Rational.approximate(0.5, { maxDenominator: 0 }), TypeError);
  assert.throws(() => Rational.approximate(0.5, { maxDenominator: 1.5 }), TypeError);
  assert.throws(() => Rational.approximate(0.5, { tolerance: 0 }), TypeError);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  toPolynomial,
  polyToString,
  polyEvaluate,
  polyAdd,
  polySubtract,
  polyMultiply,
  polyDivide,
  polyDerivative,
  polyIntegral,
  polyRoots,
  parse,
  calculate,
  CalcError,
  EvaluationError,
  ParseError,
  PolynomialError,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);
const nearList = (actual, expected, tolerance) => {
  assert.equal(actual.length, expected.length, JSON.stringify(actual));
  actual.forEach((x, i) => near(x, expected[i], tolerance));
};
const rootsOf = (c) => polyRoots(c);

test('toPolynomial expands expressions into coefficients, lowest degree first', () => {
  assert.deepEqual(toPolynomial('x^2 - 3*x + 2'), [2, -3, 1]);
  assert.deepEqual(toPolynomial('(x + 1)^3'), [1, 3, 3, 1]);
  assert.deepEqual(toPolynomial('(x - 1) * (x + 1)'), [-1, 0, 1]);
  assert.deepEqual(toPolynomial('-(x - 1) * (x + 1)'), [1, 0, -1]);
  assert.deepEqual(toPolynomial('x'), [0, 1]);
  assert.deepEqual(toPolynomial('7'), [7]);
  assert.deepEqual(toPolynomial('+x'), [0, 1]);
  assert.deepEqual(toPolynomial('2 * x^3 + x^3'), [0, 0, 0, 3]);
  assert.deepEqual(toPolynomial('(x + 1) * (x + 2) * (x + 3)'), [6, 11, 6, 1]);
});

test('cancelling terms leave the zero polynomial [0], never a negative zero', () => {
  assert.deepEqual(toPolynomial('x - x'), [0]);
  assert.deepEqual(toPolynomial('0 * x^5'), [0]);
  assert.ok(toPolynomial('-0 * x').every((c) => Object.is(c, 0)));
  assert.ok(Object.is(toPolynomial('0 - x^0 + 1')[0], 0));
  assert.deepEqual(toPolynomial('(x + 1)^2 - x^2 - 2*x - 1'), [0]);
});

test('parts without the variable are evaluated: constants, functions and other variables', () => {
  assert.deepEqual(toPolynomial('sqrt(4) * x + min(1, 2)'), [1, 2]);
  assert.deepEqual(toPolynomial('2^3 * x^2'), [0, 0, 8]);
  assert.deepEqual(toPolynomial('a * x^2 + b', { vars: { a: 3, b: -1 } }), [-1, 0, 3]);
  assert.deepEqual(toPolynomial('(a + 1) * x', { vars: { a: 1 } }), [0, 2]);
  assert.deepEqual(toPolynomial('t^2 + 1', { variable: 't' }), [1, 0, 1]);
  assert.deepEqual(toPolynomial('x^(1 + 1)'), [0, 0, 1]);
  assert.deepEqual(toPolynomial('(2 * x + 1) / 2'), [0.5, 1]);
  assert.throws(() => toPolynomial('a * x'), EvaluationError);
});

test('toPolynomial accepts a syntax tree', () => {
  assert.deepEqual(toPolynomial(parse('x^2 + 1')), [1, 0, 1]);
  assert.throws(() => toPolynomial(5), TypeError);
  assert.throws(() => toPolynomial(null), TypeError);
  assert.throws(() => toPolynomial('x', { variable: 5 }), TypeError);
});

test('expressions that are not polynomials are rejected with a PolynomialError', () => {
  assert.throws(() => toPolynomial('sin(x)'), (err) => err instanceof PolynomialError && err instanceof CalcError && err.message === "not a polynomial: function 'sin' of 'x'");
  assert.throws(() => toPolynomial('x^x'), /the exponent contains 'x'/);
  assert.throws(() => toPolynomial('2^x'), /the exponent contains 'x'/);
  assert.throws(() => toPolynomial('x^-1'), /exponent must be a non-negative integer, got -1/);
  assert.throws(() => toPolynomial('x^0.5'), /got 0.5/);
  assert.throws(() => toPolynomial('1 / x'), /cannot divide by an expression containing 'x'/);
  assert.throws(() => toPolynomial('x / x'), PolynomialError);
  assert.throws(() => toPolynomial('x / 0'), /division by zero/);
  assert.throws(() => toPolynomial('x^101'), /exponent 101 is above 100/);
  assert.throws(() => toPolynomial('f(x) = x'), /cannot expand a function definition/);
  assert.throws(() => toPolynomial('x +'), ParseError);
});

test('polyToString prints the canonical style and round-trips', () => {
  assert.equal(polyToString([2, -3, 1]), 'x ^ 2 - 3 * x + 2');
  assert.equal(polyToString([0]), '0');
  assert.equal(polyToString([5]), '5');
  assert.equal(polyToString([-5]), '-5');
  assert.equal(polyToString([0, 1]), 'x');
  assert.equal(polyToString([0, -1]), '-x');
  assert.equal(polyToString([-1, 0, 0, 2.5]), '2.5 * x ^ 3 - 1');
  assert.equal(polyToString([1, 1, 1]), 'x ^ 2 + x + 1');
  assert.equal(polyToString([0, 0, -1]), '-x ^ 2');
  assert.equal(polyToString([1, 2], { variable: 't' }), '2 * t + 1');
  for (const c of [[2, -3, 1], [0, 0, 0, 1], [-1.5, 0.25, 0, -7], [1e-7, 1], [9]]) {
    assert.deepEqual(toPolynomial(polyToString(c)), c, polyToString(c));
  }
  assert.equal(calculate(polyToString([2, -3, 1]), { x: 4 }), 6);
});

test('polyToString can print lowest degree first', () => {
  assert.equal(polyToString([2, -3, 1], { ascending: true }), '2 - 3 * x + x ^ 2');
  assert.equal(polyToString([0, 1, 0, -0.5], { ascending: true }), 'x - 0.5 * x ^ 3');
  assert.equal(polyToString([-1, 0, 2], { ascending: true, variable: 't' }), '-1 + 2 * t ^ 2');
  assert.equal(polyToString([0], { ascending: true }), '0');
  assert.equal(polyToString([0, -1], { ascending: true }), '-x');
  assert.deepEqual(toPolynomial(polyToString([2, -3, 1, 4], { ascending: true })), [2, -3, 1, 4]);
});

test('polyEvaluate uses Horner\'s rule', () => {
  assert.equal(polyEvaluate([2, -3, 1], 0), 2);
  assert.equal(polyEvaluate([2, -3, 1], 1), 0);
  assert.equal(polyEvaluate([2, -3, 1], 5), 12);
  assert.equal(polyEvaluate([7], 100), 7);
  assert.equal(polyEvaluate([0], 3), 0);
  assert.equal(polyEvaluate([1, 1, 1, 1], -1), 0);
  assert.equal(polyEvaluate(toPolynomial('(x + 2)^5'), 3), 3125);
  assert.throws(() => polyEvaluate([1, 2], '3'), TypeError);
});

test('polyAdd, polySubtract and polyMultiply', () => {
  assert.deepEqual(polyAdd([1, 2], [3, 4, 5]), [4, 6, 5]);
  assert.deepEqual(polyAdd([1, 2, 3], [0, 0, -3]), [1, 2]);
  assert.deepEqual(polySubtract([1, 2, 3], [1, 2, 3]), [0]);
  assert.deepEqual(polySubtract([0], [1, 1]), [-1, -1]);
  assert.deepEqual(polyMultiply([1, 1], [-1, 1]), [-1, 0, 1]);
  assert.deepEqual(polyMultiply([1, 2, 3], [0]), [0]);
  assert.deepEqual(polyMultiply([2], [3, 4]), [6, 8]);
  assert.deepEqual(polyMultiply([1, 1], [1, 1]), [1, 2, 1]);
  const a = [1, -2, 0, 3];
  assert.deepEqual(polyMultiply(a, [1]), a);
  assert.deepEqual(polyAdd(a, [0]), a);
});

test('trailing zero coefficients are dropped from inputs and results', () => {
  assert.deepEqual(polyAdd([1, 2, 0, 0], [0]), [1, 2]);
  assert.deepEqual(polyMultiply([1, 1, 0], [1, 0, 0]), [1, 1]);
  assert.deepEqual(polyDerivative([5, 0, 0]), [0]);
  assert.deepEqual(polyToString([1, 2, 0, 0]), '2 * x + 1');
});

test('polyDivide gives quotient and remainder', () => {
  assert.deepEqual(polyDivide([-1, 0, 1], [-1, 1]), { quotient: [1, 1], remainder: [0] });
  assert.deepEqual(polyDivide([1, 0, 1], [1, 1]), { quotient: [-1, 1], remainder: [2] });
  assert.deepEqual(polyDivide([6, 11, 6, 1], [3, 1]), { quotient: [2, 3, 1], remainder: [0] });
  assert.deepEqual(polyDivide([1, 2], [1, 2, 3]), { quotient: [0], remainder: [1, 2] });
  assert.deepEqual(polyDivide([4, 2], [2]), { quotient: [2, 1], remainder: [0] });
  assert.deepEqual(polyDivide([0], [1, 1]), { quotient: [0], remainder: [0] });
});

test('dividend = quotient * divisor + remainder, with a remainder of lower degree', () => {
  const samples = [
    [[3, -2, 0, 5, 1], [1, 0, 2]],
    [[1, 1, 1, 1, 1, 1], [2, 3]],
    [[-7, 4, 0, 0, 9], [1, -1, 1]],
    [[5, 5], [1, 1]],
  ];
  for (const [a, b] of samples) {
    const { quotient, remainder } = polyDivide(a, b);
    nearList(polyAdd(polyMultiply(quotient, b), remainder), a, 1e-9);
    assert.ok(remainder.length < b.length || (remainder.length === 1 && b.length === 1), `${a} / ${b}`);
  }
});

test('polyDivide by the zero polynomial throws', () => {
  assert.throws(() => polyDivide([1, 2], [0]), (err) => err instanceof PolynomialError && err.message === 'division by the zero polynomial');
});

test('polyDerivative and polyIntegral', () => {
  assert.deepEqual(polyDerivative([2, -3, 1]), [-3, 2]);
  assert.deepEqual(polyDerivative([1, 2, 3, 4]), [2, 6, 12]);
  assert.deepEqual(polyDerivative([5]), [0]);
  assert.deepEqual(polyDerivative([0, 1]), [1]);
  assert.deepEqual(polyIntegral([2, -3, 1]), [0, 2, -1.5, 1 / 3]);
  assert.deepEqual(polyIntegral([1], 4), [4, 1]);
  assert.deepEqual(polyIntegral([0]), [0]);
  assert.deepEqual(polyDerivative(polyIntegral([1, 2, 3, 4])), [1, 2, 3, 4]);
  assert.throws(() => polyIntegral([1], 'c'), TypeError);
});

test('functions validate coefficient arrays', () => {
  for (const bad of [null, 5, 'x', {}]) assert.throws(() => polyEvaluate(bad, 1), TypeError, String(bad));
  for (const bad of [[1, 'a'], [NaN], [Infinity], [[1]]]) assert.throws(() => polyDerivative(bad), TypeError, JSON.stringify(bad));
  assert.throws(() => polyDerivative([]), /at least one coefficient/);
  assert.throws(() => polyMultiply(new Array(150).fill(1), new Array(100).fill(1)), /degree above 200/);
  assert.throws(() => polyAdd(new Array(300).fill(1), [1]), /degree above 200/);
});

test('inputs are never modified', () => {
  const a = [1, 2, 3, 0];
  const b = [1, 1];
  const snapshot = JSON.stringify([a, b]);
  polyAdd(a, b);
  polySubtract(a, b);
  polyMultiply(a, b);
  polyDivide(a, b);
  polyDerivative(a);
  polyIntegral(a);
  polyRoots(a);
  polyToString(a);
  assert.equal(JSON.stringify([a, b]), snapshot);
});

test('roots of linear and quadratic polynomials', () => {
  assert.deepEqual(rootsOf([2, -3, 1]), [{ re: 1, im: 0 }, { re: 2, im: 0 }]);
  assert.deepEqual(rootsOf([-6, 3]), [{ re: 2, im: 0 }]);
  assert.deepEqual(rootsOf([-4, 0, 1]), [{ re: -2, im: 0 }, { re: 2, im: 0 }]);
  assert.deepEqual(rootsOf([1, -2, 1]), [{ re: 1, im: 0 }, { re: 1, im: 0 }]);
  assert.deepEqual(rootsOf([0, 1]), [{ re: 0, im: 0 }]);
  assert.deepEqual(rootsOf([1, 0, 1]), [{ re: 0, im: -1 }, { re: 0, im: 1 }]);
  assert.deepEqual(rootsOf([5, 2, 1]), [{ re: -1, im: -2 }, { re: -1, im: 2 }]);
  assert.deepEqual(rootsOf([1e-8, -1, 1e-8]).length, 2); // badly scaled: both roots still found
  near(rootsOf([1e-8, -1, 1e-8])[0].re, 1e-8, 1e-12);
});

test('roots of cubics and quartics, real and complex', () => {
  const cubic = rootsOf([-6, 11, -6, 1]);
  nearList(cubic.map((z) => z.re), [1, 2, 3]);
  assert.ok(cubic.every((z) => z.im === 0));
  const quartic = rootsOf([-1, 0, 0, 0, 1]); // x^4 - 1
  assert.deepEqual(quartic, [{ re: -1, im: 0 }, { re: 0, im: -1 }, { re: 0, im: 1 }, { re: 1, im: 0 }]);
  const mixed = rootsOf(toPolynomial('(x - 2) * (x^2 + 2*x + 5)')); // 2 and -1 +- 2i
  assert.equal(mixed.length, 3);
  near(mixed[0].re, -1);
  near(mixed[0].im, -2);
  near(mixed[1].im, 2);
  assert.deepEqual(mixed[2], { re: 2, im: 0 });
  const fifth = rootsOf([1, 0, 0, 0, 0, 1]); // x^5 + 1
  assert.equal(fifth.length, 5);
  near(fifth[0].re, -1);
  for (const z of fifth) near(Math.hypot(z.re, z.im), 1);
});

test('zero roots are found exactly and counted by multiplicity', () => {
  assert.deepEqual(rootsOf([0, 0, 1, -3]), [{ re: 0, im: 0 }, { re: 0, im: 0 }, { re: 1 / 3, im: 0 }]);
  assert.deepEqual(rootsOf([0, -1, 0, 1]).map((z) => z.re), [-1, 0, 1]);
});

test('every root makes the polynomial vanish', () => {
  const samples = [[2, -3, 1], [-6, 11, -6, 1], [10, -3, 0, 2, 1], [1, 2, 3, 4, 5, 6], [-7, 0, 1, 0, 0, 3]];
  for (const c of samples) {
    const roots = rootsOf(c);
    assert.equal(roots.length, c.length - 1);
    for (const { re, im } of roots) {
      // evaluate the polynomial at re + im*i by Horner's rule on complex pairs
      let acc = [0, 0];
      for (let i = c.length - 1; i >= 0; i--) acc = [acc[0] * re - acc[1] * im + c[i], acc[0] * im + acc[1] * re];
      assert.ok(Math.hypot(...acc) < 1e-7, `${c}: residual ${Math.hypot(...acc)} at ${re} + ${im}i`);
    }
  }
});

test('repeated roots are found to reduced accuracy', () => {
  const triple = rootsOf(toPolynomial('(x - 1)^3'));
  assert.equal(triple.length, 3);
  for (const z of triple) {
    near(z.re, 1, 1e-3);
    near(z.im, 0, 1e-3);
  }
});

test('roots of constants and of the zero polynomial', () => {
  assert.deepEqual(rootsOf([5]), []);
  assert.throws(() => rootsOf([0]), (err) => err instanceof PolynomialError && err.message === 'every number is a root of the zero polynomial');
  assert.deepEqual(rootsOf([1, 1, 0, 0]), [{ re: -1, im: 0 }]);
});

test('roots from expanded products match the factors', () => {
  const factors = [-3.5, -1, 0.5, 4, 7];
  const p = factors.reduce((acc, r) => polyMultiply(acc, [-r, 1]), [1]);
  nearList(rootsOf(p).map((z) => z.re), factors, 1e-8);
});

test('repl :poly expands expressions, using assigned variables', () => {
  const { stdout, stderr, code } = runRepl(':poly (x+1)^3\n:poly x^2 - 3*x + 2\nk = 3\n:poly k*x^2 - k\n:poly 5\n:poly x - x\n');
  assert.equal(stdout, 'x ^ 3 + 3 * x ^ 2 + 3 * x + 1\nx ^ 2 - 3 * x + 2\nk = 3\n3 * x ^ 2 - 3\n5\n0\n');
  assert.equal(stderr, '');
  assert.equal(code, 0);
  assert.equal(runRepl('k = 3\n:poly k*x\n', ['--exact']).stdout, 'k = 3\n3 * x\n');
});

test('repl :roots prints real and complex roots', () => {
  const { stdout, stderr } = runRepl(':roots x^2 - 3*x + 2\n:roots x^2 + 1\n:roots x^2 + 2*x + 5\n:roots x^3 - 6*x^2 + 11*x - 6\n:roots x^4 - 1\n:roots 5\n:roots 2*x + 1\n');
  assert.equal(stdout, '1, 2\n-i, i\n-1 - 2i, -1 + 2i\n1, 2, 3\n-1, -i, i, 1\n(no roots)\n-0.5\n');
  assert.equal(stderr, '');
});

test('repl :polydiv prints quotient and remainder', () => {
  const { stdout, stderr } = runRepl(':polydiv x^2 - 1 by x - 1\n:polydiv x^2 + 1 by x + 1\n:polydiv x by x^2\n');
  assert.equal(stdout, 'quotient: x + 1\nremainder: 0\nquotient: x - 1\nremainder: 2\nquotient: 0\nremainder: x\n');
  assert.equal(stderr, '');
});

test('repl polynomial commands report errors on stderr and keep going', () => {
  const { stdout, stderr } = runRepl(':poly\n:poly sin(x)\n:poly y\n:roots 0\n:polydiv x by 0\n:polydiv x\n:poly x +\n1 + 1\n');
  assert.equal(stdout, '2\n');
  assert.deepEqual(stderr.trim().split('\n'), [
    'error: usage: :poly <expression in x>',
    "error: not a polynomial: function 'sin' of 'x'",
    "error: undefined variable 'y'",
    'error: every number is a root of the zero polynomial',
    'error: division by the zero polynomial',
    'error: expected "<polynomial> by <polynomial>", for example "x^2 - 1 by x - 1"',
    'error: unexpected end of input at position 3',
  ]);
});

test('repl :help mentions the polynomial commands', () => {
  const help = runRepl(':help\n').stdout;
  assert.ok(help.includes(':poly EXPR'));
  assert.ok(help.includes(':polydiv A by B'));
});

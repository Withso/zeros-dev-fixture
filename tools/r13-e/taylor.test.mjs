import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { taylor, parse, polyEvaluate, polyDerivative, polyRoots, calculate, CalcError, EvaluationError, NumericError, ParseError } from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const near = (a, b, tolerance = 1e-12) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);
const nearList = (actual, expected, tolerance = 1e-12) => {
  assert.equal(actual.length, expected.length, JSON.stringify(actual));
  actual.forEach((x, i) => near(x, expected[i], tolerance));
};

test('sin and cos give the familiar series', () => {
  nearList(taylor('sin(x)', { order: 7 }), [0, 1, 0, -1 / 6, 0, 1 / 120, 0, -1 / 5040]);
  nearList(taylor('cos(x)', { order: 6 }), [1, 0, -1 / 2, 0, 1 / 24, 0, -1 / 720]);
  assert.equal(taylor('sin(x)', { order: 7 }).length, 8);
});

test('the default order is 5 and trailing zero coefficients are dropped', () => {
  nearList(taylor('sin(x)'), [0, 1, 0, -1 / 6, 0, 1 / 120]);
  assert.equal(taylor('cos(x)').length, 5); // the x^5 coefficient is zero
  assert.deepEqual(taylor('x^2', { order: 10 }), [0, 0, 1]);
});

test('geometric and binomial series', () => {
  assert.deepEqual(taylor('1 / (1 - x)', { order: 5 }), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(taylor('1 / (1 + x)', { order: 4 }), [1, -1, 1, -1, 1]);
  assert.deepEqual(taylor('(1 + x)^5', { order: 8 }), [1, 5, 10, 10, 5, 1]);
  assert.deepEqual(taylor('(1 + x)^5', { order: 3 }), [1, 5, 10, 10]);
  assert.deepEqual(taylor('(1 + x)^-2', { order: 4 }), [1, -2, 3, -4, 5]);
});

test('non-integer powers and sqrt use the binomial series', () => {
  nearList(taylor('sqrt(1 + x)', { order: 5 }), [1, 1 / 2, -1 / 8, 1 / 16, -5 / 128, 7 / 256]);
  nearList(taylor('(1 + x)^0.5', { order: 5 }), taylor('sqrt(1 + x)', { order: 5 }));
  nearList(taylor('(1 + x)^(1/3)', { order: 3 }), [1, 1 / 3, -1 / 9, 5 / 81]);
  nearList(taylor('1 / sqrt(1 - x)', { order: 3 }), [1, 1 / 2, 3 / 8, 5 / 16]);
  nearList(taylor('(4 + x)^1.5', { order: 2 }), [8, 3, 0.1875]); // 1.5 * 4^0.5 and 1.5 * 0.5 / 2 * 4^-0.5
});

test('products, quotients and compositions match known identities', () => {
  nearList(taylor('sin(x)^2', { order: 6 }), [0, 0, 1, 0, -1 / 3, 0, 2 / 45]); // (1 - cos 2x) / 2
  nearList(taylor('sin(x) * cos(x)', { order: 5 }), [0, 1, 0, -2 / 3, 0, 2 / 15]); // sin(2x) / 2
  nearList(taylor('sin(2 * x)', { order: 5 }), [0, 2, 0, -4 / 3, 0, 4 / 15]);
  nearList(taylor('sin(x) / (1 - x)', { order: 4 }), [0, 1, 1, 5 / 6, 5 / 6]); // partial sums of sin's series
  const identity = taylor('sin(x)^2 + cos(x)^2', { order: 8 }); // 1, up to rounding noise in the other coefficients
  near(identity[0], 1);
  identity.slice(1).forEach((c) => near(c, 0, 1e-15));
  nearList(taylor('cos(x) - 1 + x^2 / 2', { order: 6 }), [0, 0, 0, 0, 1 / 24, 0, -1 / 720]);
});

test('the series approximates the function: a property check over many expressions and points', () => {
  const cases = [
    // sqrt(1 + x^2) and 1 / (1 + x^2) have poles or branch points at +-i, so the radius of convergence is 1
    // and points like -0.6 need a high order; 40 terms are plenty everywhere below.
    ['sin(cos(x)) / (2 + x)', 0, [0.3, -0.4]],
    ['sqrt(1 + x^2) * cos(x)', 0, [0.5, -0.6]],
    ['(1 + x)^2.5 - sin(2 * x)', 0, [0.2, -0.3]],
    ['1 / (3 - x) + sin(x)^3', 0, [0.4, -0.5]],
    ['sin(x) * sqrt(2 + sin(x))', 1, [1.2, 0.7]],
    ['cos(x^2) / (1 + x^2)', 0, [0.4, -0.5]],
  ];
  for (const [source, at, points] of cases) {
    const series = taylor(source, { at, order: 40 });
    for (const x of points) near(polyEvaluate(series, x), calculate(source, { x }), 1e-9);
  }
});

test('the truncation error shrinks as the order grows', () => {
  const error = (order) => Math.abs(polyEvaluate(taylor('sin(x)', { order }), 1) - Math.sin(1));
  assert.ok(error(3) > error(5) && error(5) > error(7) && error(7) > error(9));
  assert.ok(error(13) < 1e-12);
  near(polyEvaluate(taylor('sin(x)', { order: 40 }), 3), Math.sin(3), 1e-12);
});

test('differentiating the series gives the series of the derivative', () => {
  // d/dx [sin(x) * (1 + x)] = cos(x) * (1 + x) + sin(x)
  nearList(polyDerivative(taylor('sin(x) * (1 + x)', { order: 9 })), taylor('cos(x) * (1 + x) + sin(x)', { order: 8 }));
  // d/dx sqrt(1 + x^2) = x / sqrt(1 + x^2)
  nearList(polyDerivative(taylor('sqrt(1 + x^2)', { order: 11 })), taylor('x / sqrt(1 + x^2)', { order: 10 }));
});

test('expanding around another point gives powers of x or powers of (x - at)', () => {
  assert.deepEqual(taylor('1 / x', { at: 1, order: 3 }), [4, -6, 4, -1]);
  assert.deepEqual(taylor('1 / x', { at: 1, order: 3, centered: true }), [1, -1, 1, -1]);
  assert.deepEqual(taylor('x^2', { at: 3, order: 5 }), [0, 0, 1]);
  assert.deepEqual(taylor('x^2', { at: 3, order: 5, centered: true }), [9, 6, 1]);
  nearList(taylor('sqrt(x)', { at: 4, order: 3, centered: true }), [2, 1 / 4, -1 / 64, 1 / 512]);
  nearList(taylor('sin(x)', { at: Math.PI / 2, order: 4, centered: true }), [1, 0, -1 / 2, 0, 1 / 24], 1e-15);
  nearList(taylor('x^3', { at: -2, order: 3, centered: true }), [-8, 12, -6, 1]);
});

test('the expanded form is a polynomial in x that polyEvaluate and polyRoots accept', () => {
  const series = taylor('sin(x)', { order: 9 });
  const roots = polyRoots(series).filter((z) => z.im === 0).map((z) => z.re);
  assert.ok(roots.some((r) => Math.abs(r) < 1e-6));
  assert.ok(roots.some((r) => Math.abs(r - Math.PI) < 1e-2)); // the next zero of sin, roughly
  near(polyEvaluate(taylor('1 / x', { at: 2, order: 12 }), 2.1), 1 / 2.1, 1e-9);
});

test('order 0 is the value at the point', () => {
  assert.deepEqual(taylor('x', { order: 0 }), [0]);
  assert.deepEqual(taylor('x + 4', { order: 0, at: 2 }), [6]);
  nearList(taylor('cos(x)', { order: 0 }), [1]);
});

test('constants, other variables, functions and a different variable name', () => {
  assert.deepEqual(taylor('5', { order: 3 }), [5]);
  assert.deepEqual(taylor('a * x + b', { vars: { a: 2, b: 1 } }), [1, 2]);
  assert.deepEqual(taylor('sqrt(4) * x + min(1, 2)', { order: 3 }), [1, 2]);
  assert.deepEqual(taylor('t^2 + 1', { variable: 't', order: 3 }), [1, 0, 1]);
  assert.deepEqual(taylor('a^2 * x^2', { vars: { a: 3 } }), [0, 0, 9]);
  const functions = new Map();
  functions.set('double', { params: ['u'], body: parse('2 * u') });
  assert.deepEqual(taylor('double(3) * x', { functions }), [0, 6]);
  assert.deepEqual(taylor('x - x', { order: 3 }), [0]);
});

test('a syntax tree may be passed instead of text', () => {
  nearList(taylor(parse('cos(x)'), { order: 4 }), [1, 0, -1 / 2, 0, 1 / 24]);
});

test('unary signs and subtraction', () => {
  assert.deepEqual(taylor('-x', { order: 2 }), [0, -1]);
  assert.deepEqual(taylor('+x', { order: 2 }), [0, 1]);
  assert.deepEqual(taylor('1 - x - x^2', { order: 4 }), [1, -1, -1]);
  nearList(taylor('-sin(x)', { order: 3 }), [0, -1, 0, 1 / 6]);
});

test('poles and branch points are reported as NumericError', () => {
  assert.throws(() => taylor('1 / x'), (err) => err instanceof NumericError && err instanceof CalcError && err.message.startsWith('division by zero at x = 0'));
  assert.throws(() => taylor('1 / (x - 2)', { at: 2 }), /division by zero at x = 2/);
  assert.throws(() => taylor('sin(x) / x'), /removable singularities/);
  assert.throws(() => taylor('sqrt(x)'), (err) => err instanceof NumericError && err.message === 'sqrt(0) is not analytic at x = 0');
  assert.throws(() => taylor('x^0.5'), /is not analytic at x = 0/);
  assert.throws(() => taylor('x^-1'), NumericError);
});

test('what cannot be expanded is reported', () => {
  assert.throws(() => taylor('x^x'), /exponent contains 'x'/);
  assert.throws(() => taylor('2^x'), /exponent contains 'x'/);
  assert.throws(() => taylor('min(x, 1)'), /cannot expand function 'min' of 'x'; only sin, cos and sqrt are supported/);
  assert.throws(() => taylor('f(x) = x'), /cannot expand a function definition/);
  assert.throws(() => taylor('x +'), ParseError);
});

test('evaluation errors come through as EvaluationError', () => {
  assert.throws(() => taylor('sqrt(x)', { at: -1 }), (err) => err instanceof EvaluationError && err.message === 'sqrt(-1) is not a real number');
  assert.throws(() => taylor('(x - 5)^0.5'), EvaluationError);
  assert.throws(() => taylor('a * x'), EvaluationError); // a is not defined
  assert.throws(() => taylor('x / 0'), NumericError);
  assert.throws(() => taylor('1 / 0 + x'), EvaluationError);
});

test('invalid options throw TypeError or RangeError', () => {
  assert.throws(() => taylor('x', { order: -1 }), /order must be between 0 and 100/);
  assert.throws(() => taylor('x', { order: 101 }), RangeError);
  assert.throws(() => taylor('x', { order: 2.5 }), TypeError);
  assert.throws(() => taylor('x', { at: NaN }), TypeError);
  assert.throws(() => taylor('x', { at: '1' }), TypeError);
  assert.throws(() => taylor('x', { variable: '1x' }), TypeError);
  assert.throws(() => taylor('x', null), TypeError);
  assert.throws(() => taylor(5), TypeError);
  assert.throws(() => taylor(null), TypeError);
});

test('high orders are fast and stay finite', () => {
  const started = Date.now();
  const series = taylor('sin(cos(x)) / (2 + x) * sqrt(1 + x^2)', { order: 100 });
  assert.ok(Date.now() - started < 2000);
  assert.ok(series.every(Number.isFinite));
  assert.ok(series.length > 90);
});

test('repl :taylor prints the series in ascending order', () => {
  const { stdout, stderr, code } = runRepl(':taylor sin(x) order 7\n:taylor cos(x)\n:taylor 1/(1 - x) order 4\n:taylor sqrt(1 + x) order 4\n:taylor 5\n');
  assert.equal(
    stdout,
    'x - 0.166666666667 * x ^ 3 + 0.00833333333333 * x ^ 5 - 0.000198412698413 * x ^ 7\n' +
      '1 - 0.5 * x ^ 2 + 0.0416666666667 * x ^ 4\n' +
      '1 + x + x ^ 2 + x ^ 3 + x ^ 4\n' +
      '1 + 0.5 * x - 0.125 * x ^ 2 + 0.0625 * x ^ 3 - 0.0390625 * x ^ 4\n' +
      '5\n',
  );
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('repl :taylor at a point prints powers of (x - a) and the series parses back', () => {
  const { stdout } = runRepl(':taylor 1/x at 1 order 3\n:taylor 1/x at -2 order 2\n:taylor sin(x) at 1.5707963267948966 order 4\n');
  assert.equal(
    stdout,
    '1 - (x - 1) + (x - 1) ^ 2 - (x - 1) ^ 3\n' +
      '-0.5 - 0.25 * (x + 2) - 0.125 * (x + 2) ^ 2\n' +
      '1 - 0.5 * (x - 1.5707963267948966) ^ 2 + 0.0416666666667 * (x - 1.5707963267948966) ^ 4\n',
  );
  assert.ok(Math.abs(calculate('1 - (x - 1) + (x - 1) ^ 2 - (x - 1) ^ 3', { x: 1.1 }) - 1 / 1.1) < 1e-3);
});

test('repl :taylor uses assigned variables, also in exact mode, and an expression for the point', () => {
  for (const args of [[], ['--exact']]) {
    const { stdout, stderr } = runRepl('k = 3\n:taylor k*x^2 + 1\n:taylor 1/x at 2*k - 5 order 1\n', args);
    assert.equal(stdout, 'k = 3\n1 + 3 * x ^ 2\n1 - (x - 1)\n');
    assert.equal(stderr, '');
  }
});

test('repl :taylor reports errors on stderr and keeps going', () => {
  const { stdout, stderr } = runRepl(':taylor\n:taylor 1/x\n:taylor x^x\n:taylor sin(x) order 101\n:taylor y\n:taylor sqrt(x) at -1\n1 + 1\n');
  assert.equal(stdout, '2\n');
  assert.deepEqual(stderr.trim().split('\n'), [
    'error: usage: :taylor <expression> [at <a>] [order <n>]',
    'error: division by zero at x = 0 (removable singularities such as sin(x) / x are not supported)',
    "error: cannot expand a power whose exponent contains 'x'",
    'error: order must be between 0 and 100',
    "error: undefined variable 'y'",
    'error: sqrt(-1) is not a real number',
  ]);
});

test('repl :help mentions :taylor', () => {
  assert.ok(runRepl(':help\n').stdout.includes(':taylor EXPR'));
});

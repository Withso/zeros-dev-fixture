import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  integrate,
  findRoot,
  findRoots,
  derivative,
  calculate,
  evaluate,
  parse,
  CalcError,
  EvaluationError,
  NumericError,
  ParseError,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} is not within ${tolerance} of ${expected}`);

// ---------------------------------------------------------------------------
// integrate
// ---------------------------------------------------------------------------

test('integrate computes polynomial integrals', () => {
  near(integrate('x^2', 0, 3), 9);
  near(integrate('3*x^2 + 2*x + 1', 0, 2), 14);
  near(integrate('5', 0, 2), 10);
  near(integrate('x', -1, 1), 0);
  near(integrate('x^3 - x', -2, 3), (81 / 4 - 9 / 2) - (4 - 2));
});

test('integrate handles trigonometric integrands', () => {
  near(integrate('sin(x)', 0, Math.PI), 2);
  near(integrate('cos(x)', 0, Math.PI / 2), 1);
  near(integrate('sin(x)^2', 0, Math.PI), Math.PI / 2);
  near(integrate('sin(x) * cos(x)', 0, Math.PI / 2), 0.5);
});

test('integrate negates reversed bounds and returns 0 for equal bounds', () => {
  near(integrate('x^2', 3, 0), -9);
  near(integrate('sin(x)', Math.PI, 0), -2);
  assert.equal(integrate('x^2', 2, 2), 0);
  assert.equal(integrate('1 / x', 0, 0), 0);
});

test('integrate copes with an integrable singularity in the derivative', () => {
  near(integrate('sqrt(x)', 0, 4), 16 / 3, 1e-7);
  near(integrate('1 / x', 1, 2), Math.log(2));
  near(integrate('1 / (1 + x^2)', -1, 1), Math.PI / 2);
});

test('integrate catches rapid oscillation that a coarse start would miss', () => {
  near(integrate('sin(10*x)^2', 0, Math.PI), Math.PI / 2, 1e-8);
  near(integrate('sin(4*x)^2', 0, 2 * Math.PI), Math.PI, 1e-8);
});

test('integrate takes the variable, constants and user-defined functions as options', () => {
  near(integrate('a * t^2', 0, 3, { variable: 't', vars: { a: 2 } }), 18);
  const functions = new Map();
  calculate('f(x) = x^2 + 1', {}, functions);
  near(integrate('f(x)', 0, 3, { functions }), 12);
  near(integrate('x * k', 0, 2, { vars: { k: 5, x: 100 } }), 10); // the integration variable wins over vars.x
});

test('integrate accepts a syntax tree and rejects definitions', () => {
  near(integrate(parse('x^2'), 0, 3), 9);
  assert.throws(() => integrate('f(x) = x', 0, 1), (err) => err instanceof NumericError && /function definition/.test(err.message));
  assert.throws(() => integrate(parse('f(x) = x'), 0, 1), NumericError);
  for (const bad of [5, null, undefined]) {
    assert.throws(() => integrate(bad, 0, 1), TypeError);
  }
});

test('integrate validates bounds, tolerance and variable', () => {
  for (const bad of [NaN, Infinity, '1', null, undefined]) {
    assert.throws(() => integrate('x', bad, 1), TypeError, String(bad));
    assert.throws(() => integrate('x', 0, bad), TypeError, String(bad));
  }
  for (const bad of [0, -1, NaN, '1e-3']) {
    assert.throws(() => integrate('x', 0, 1, { tolerance: bad }), RangeError, String(bad));
  }
  for (const bad of ['', '1x', 5]) {
    assert.throws(() => integrate('x', 0, 1, { variable: bad }), TypeError, String(bad));
  }
});

test('integrate reports non-finite values and evaluation errors', () => {
  assert.throws(() => integrate('x^1000', 0, 1000), (err) => err instanceof NumericError && /not finite/.test(err.message));
  assert.throws(() => integrate('1 / x', -1, 1), EvaluationError); // hits x = 0
  assert.throws(() => integrate('sqrt(x)', -1, 1), EvaluationError);
  assert.throws(() => integrate('y', 0, 1), /undefined variable 'y'/);
  assert.throws(() => integrate('1 +', 0, 1), ParseError);
});

test('integrate gives up on integrands that are too irregular', () => {
  assert.throws(
    () => integrate('sin(1000000 * x)', 0, 1000),
    (err) => err instanceof NumericError && /too irregular/.test(err.message),
  );
  assert.throws(() => integrate('x^2', 0, 3, { maxEvaluations: 10 }), NumericError);
});

test('integrating a derivative recovers the change in the function (fundamental theorem)', () => {
  const corpus = ['x^3 + 2*x', 'x * sin(x)', 'sqrt(x + 1)', 'x^2 / (x + 1)', 'cos(2*x)', '1 / x', 'sin(x)^2'];
  for (const src of corpus) {
    const f = (x) => calculate(src, { x });
    near(integrate(derivative(src), 0.5, 2), f(2) - f(0.5), 1e-8);
  }
});

// ---------------------------------------------------------------------------
// findRoot
// ---------------------------------------------------------------------------

test('findRoot uses Newton from a guess', () => {
  near(findRoot('x^2 - 2', { guess: 1 }), Math.SQRT2);
  near(findRoot('x^2 - 2', { guess: -1 }), -Math.SQRT2);
  near(findRoot('x^3 - 2*x - 5', { guess: 2 }), 2.0945514815423265);
});

test('findRoot accepts an equation with = and defaults the guess to 0', () => {
  near(findRoot('cos(x) = x', { guess: 1 }), 0.7390851332151607);
  near(findRoot('x^2 = 4', { guess: 1 }), 2);
  near(findRoot('x^2 = 4', { guess: -1 }), -2);
  near(findRoot('x - 3'), 3);
  near(findRoot('2*x + 1 = 0'), -0.5);
});

test('findRoot searches a bracketing interval', () => {
  near(findRoot('x^3 - x - 2', { from: 1, to: 2 }), 1.5213797068045676);
  near(findRoot('cos(x) - x', { from: 0, to: 1 }), 0.7390851332151607);
  near(findRoot('x^2 - 2', { from: -2, to: 0 }), -Math.SQRT2);
  assert.equal(findRoot('x - 1', { from: 1, to: 5 }), 1); // root at an endpoint
  assert.equal(findRoot('x - 5', { from: 1, to: 5 }), 5);
});

test('findRoot works when no symbolic derivative exists', () => {
  near(findRoot('max(x, 0) - 1', { from: 0, to: 3 }), 1);
  near(findRoot('min(x^2, 4) - 3', { from: 0, to: 5 }), Math.sqrt(3));
  const functions = new Map();
  calculate('g(x) = x^3 - 8', {}, functions);
  near(findRoot('g(x)', { guess: 3, functions }), 2);
  near(findRoot('g(x)', { from: 0, to: 5, functions }), 2);
});

test('findRoot reports a missing sign change, a zero derivative and non-convergence', () => {
  assert.throws(() => findRoot('x^2 + 1', { from: -1, to: 1 }), (err) => err instanceof NumericError && /no sign change on \[-1, 1\]/.test(err.message));
  assert.throws(() => findRoot('x^2 - 4'), (err) => err instanceof NumericError && /derivative is zero at x = 0/.test(err.message));
  assert.throws(() => findRoot('x^2 + 1', { guess: 1, maxIterations: 30 }), NumericError);
  assert.throws(() => findRoot('x^3 - 2*x + 2', { guess: 0, maxIterations: 20 }), NumericError); // Newton cycles between 0 and 1
});

test('findRoot takes the variable and constants as options', () => {
  near(findRoot('a*t - 6', { variable: 't', vars: { a: 2 }, guess: 1 }), 3);
  near(findRoot('k*x^2 = 8', { vars: { k: 2 }, guess: 1 }), 2);
});

test('findRoot validates its options', () => {
  assert.throws(() => findRoot('x', { from: 0 }), TypeError);
  assert.throws(() => findRoot('x', { to: 1 }), TypeError);
  assert.throws(() => findRoot('x', { from: 2, to: 1 }), RangeError);
  assert.throws(() => findRoot('x', { from: 0, to: NaN }), TypeError);
  assert.throws(() => findRoot('x', { guess: Infinity }), TypeError);
  assert.throws(() => findRoot('x', { tolerance: 0 }), RangeError);
  assert.throws(() => findRoot('x', { maxIterations: -5 }), RangeError);
  assert.throws(() => findRoot('x', { variable: '1x' }), TypeError);
  assert.throws(() => findRoot(5), TypeError);
});

test('findRoot reports syntax problems in the equation', () => {
  assert.throws(() => findRoot('x = 1 = 2'), (err) => err instanceof ParseError && /only one =/.test(err.message));
  assert.throws(() => findRoot('x^ = 2'), ParseError);
  assert.throws(() => findRoot('= 2'), ParseError);
  assert.throws(() => findRoot('f(x) = x', { guess: 1 }), EvaluationError); // read as the equation f(x) = x, and f is undefined
});

// ---------------------------------------------------------------------------
// findRoots
// ---------------------------------------------------------------------------

test('findRoots lists every root in an interval, in order', () => {
  const cubic = findRoots('x^3 - x', { from: -2, to: 2 });
  assert.equal(cubic.length, 3);
  near(cubic[0], -1);
  near(cubic[1], 0);
  near(cubic[2], 1);
  const sines = findRoots('sin(x)', { from: 0, to: 10 });
  assert.equal(sines.length, 4);
  [0, Math.PI, 2 * Math.PI, 3 * Math.PI].forEach((expected, i) => near(sines[i], expected));
  const wide = findRoots('(x - 1) * (x - 2) * (x - 3) * (x - 4)', { from: 0, to: 5 });
  assert.equal(wide.length, 4);
  wide.forEach((root, i) => near(root, i + 1));
});

test('findRoots handles equations, constants and endpoints', () => {
  const roots = findRoots('x^2 = a', { from: -5, to: 5, vars: { a: 9 } });
  assert.equal(roots.length, 2);
  near(roots[0], -3);
  near(roots[1], 3);
  assert.deepEqual(findRoots('x - 1', { from: 1, to: 2 }), [1]);
  assert.deepEqual(findRoots('x - 2', { from: 1, to: 2 }), [2]);
});

test('findRoots returns an empty array when there is no root and ignores poles', () => {
  assert.deepEqual(findRoots('x^2 + 1', { from: -3, to: 3 }), []);
  assert.deepEqual(findRoots('1 / x', { from: -1, to: 1 }), []);
  const rootsWithPole = findRoots('1 / x - 1', { from: -2, to: 2 });
  assert.equal(rootsWithPole.length, 1);
  near(rootsWithPole[0], 1);
});

test('findRoots skips stretches where the expression is undefined', () => {
  const roots = findRoots('sqrt(x) - 2', { from: -10, to: 10 });
  assert.equal(roots.length, 1);
  near(roots[0], 4);
  assert.deepEqual(findRoots('sqrt(x) + 1', { from: -10, to: 10 }), []);
});

test('findRoots validates its options', () => {
  assert.throws(() => findRoots('x'), TypeError);
  assert.throws(() => findRoots('x', { from: 0 }), TypeError);
  assert.throws(() => findRoots('x', { from: 1, to: 0 }), RangeError);
  assert.throws(() => findRoots('x', { from: 0, to: 1, samples: 0 }), RangeError);
  assert.throws(() => findRoots('x', { from: 0, to: 1, samples: 2.5 }), RangeError);
});

test('every root found really is a root', () => {
  const corpus = ['x^3 - 6*x^2 + 11*x - 6', 'sin(x) - x/3', 'cos(2*x) - 0.2', 'x^4 - 5*x^2 + 4', 'x * sin(x) - 1'];
  for (const src of corpus) {
    const roots = findRoots(src, { from: -6, to: 6 });
    assert.ok(roots.length >= 2, `${src} should have several roots in [-6, 6], found ${roots}`);
    for (const root of roots) {
      assert.ok(Math.abs(calculate(src, { x: root })) < 1e-8, `${src} at ${root}`);
    }
  }
});

test('numeric errors are CalcErrors', () => {
  assert.ok(new NumericError('x') instanceof CalcError);
  assert.throws(() => findRoot('x^2 + 1', { from: -1, to: 1 }), CalcError);
  assert.equal(evaluate(parse('1'), {}), 1);
});

// ---------------------------------------------------------------------------
// REPL :integrate and :solve
// ---------------------------------------------------------------------------

test('repl :integrate and :solve use assigned variables as constants', () => {
  const { stdout, stderr, code } = runRepl(
    'a = 2\n:integrate a*x from 0 to 3\n:solve a*x = 6 near 1\n:solve x^3 - x from -2 to 2\n:integrate sin(x) from 0 to 3.141592653589793\n:solve cos(x) = x\n:solve x^2 + 1 from -3 to 3\nans\n',
  );
  assert.equal(stdout, 'a = 2\n9\n3\n-1, 0, 1\n2\n0.739085133215\n(no roots found)\n2\n');
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('repl bounds may be expressions, and --exact sessions pass exact variables as numbers', () => {
  const { stdout } = runRepl('pi = 3.141592653589793\n:integrate sin(x) from 0 to pi\n:integrate cos(x) from 0 to pi / 2\n:solve x^2 = 2 near 1\n');
  assert.equal(stdout, 'pi = 3.14159265359\n2\n1\n1.41421356237\n');
  const exact = runRepl('a = 1/2\n:integrate a*x from 0 to 2\n:solve a*x = 3 near 1\n', ['--exact']);
  assert.equal(exact.stdout, 'a = 1/2\n1\n6\n');
});

test('repl :integrate and :solve report usage and numeric errors and keep going, and :help lists them', () => {
  const { stdout, stderr, code } = runRepl(
    ':integrate\n:integrate x from 0\n:integrate 1/x from -1 to 1\n:solve\n:solve x^2 - 4\n:solve x^2 + 1 near 1\n:solve x - 1 from 3 to 0\n:integrate x from 0 to q\n1 + 1\n',
  );
  assert.equal(stdout, '2\n');
  const lines = stderr.trim().split('\n');
  assert.equal(lines.length, 8);
  assert.equal(lines[0], 'error: usage: :integrate <expression> from <a> to <b>');
  assert.equal(lines[1], 'error: usage: :integrate <expression> from <a> to <b>');
  assert.equal(lines[2], 'error: division by zero');
  assert.equal(lines[3], 'error: usage: :solve <expression or equation> [near <guess> | from <a> to <b>]');
  assert.match(lines[4], /^error: the derivative is zero at x = 0/);
  assert.match(lines[5], /^error: the derivative is zero at x = 0|^error: no convergence/);
  assert.equal(lines[6], 'error: from must be less than to');
  assert.equal(lines[7], "error: undefined variable 'q'");
  assert.equal(code, 0);
  const help = runRepl(':help\n').stdout;
  assert.ok(help.includes(':integrate EXPR from A to B'));
  assert.ok(help.includes(':solve EQ'));
});

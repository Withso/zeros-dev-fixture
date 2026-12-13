import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse, calculate, integrate, bisect, newton, roots, CalcEvalError } from './calc.mjs';

const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} expected ${expected}, got ${actual}`);

// ------------------------------------------------------------------ integrate

test('integrate: polynomials up to degree 3 are exact', () => {
  near(integrate('x^2', 0, 3), 9, 1e-12);
  near(integrate('x^3 - 2*x + 1', -1, 2), 3.75, 1e-12, 'cubic');
  near(integrate('5', 2, 6), 20, 1e-12);
});

test('integrate: smooth functions are accurate', () => {
  near(integrate('sin(x)', 0, Math.PI), 2, 1e-9);
  near(integrate('cos(x)', 0, Math.PI / 2), 1, 1e-9);
  near(integrate('1/x', 1, Math.E ** 2), 2 * 1, 1e-6, 'ln');
  near(integrate('sqrt(x)', 0, 4), 16 / 3, 1e-4, 'sqrt has a singular derivative at 0');
});

test('integrate: reversed bounds negate and equal bounds give zero', () => {
  near(integrate('x^2', 3, 0), -9, 1e-12);
  assert.equal(integrate('x^2', 2, 2), 0);
});

test('integrate: other variable names and extra variables', () => {
  near(integrate('a * t', 0, 2, { variable: 't', vars: { a: 3 } }), 6, 1e-12);
  near(integrate('x * y', 0, 2, { vars: { y: 0.5 } }), 1, 1e-12);
});

test('integrate: user-defined functions and ASTs', () => {
  const functions = new Map();
  calculate('f(x) = x * 2', {}, functions);
  near(integrate('f(x)', 0, 1, { functions }), 1, 1e-12);
  near(integrate(parse('x'), 0, 4), 8, 1e-12);
});

test('integrate: the intervals option controls accuracy', () => {
  near(integrate('x^4', 0, 1, { intervals: 2 }), 0.2083333333333333, 1e-12, 'two intervals');
  near(integrate('x^4', 0, 1), 0.2, 1e-12, 'default');
  near(integrate('x^4', 0, 1, { intervals: 10 }), 0.2, 1e-4, 'ten intervals');
});

test('integrate: invalid arguments and undefined values are rejected', () => {
  for (const intervals of [1, 3, 0, -2, 1.5, '10']) {
    assert.throws(() => integrate('x', 0, 1, { intervals }), RangeError, String(intervals));
  }
  for (const bad of [NaN, Infinity, '1', undefined, null]) {
    assert.throws(() => integrate('x', bad, 1), TypeError, String(bad));
    assert.throws(() => integrate('x', 0, bad), TypeError, String(bad));
  }
  assert.throws(() => integrate('1/x', 0, 1), /Division by zero/);
  assert.throws(() => integrate('x + nope', 0, 1), /Undefined variable "nope"/);
  assert.throws(() => integrate('f(x) = x', 0, 1), TypeError);
  assert.throws(() => integrate('x', 0, 1, { variable: '1x' }), TypeError);
  assert.throws(() => integrate(null, 0, 1), TypeError);
});

// --------------------------------------------------------------------- bisect

test('bisect: finds a root inside a bracket', () => {
  near(bisect('x^2 - 2', 0, 2), Math.SQRT2, 1e-11);
  near(bisect('cos(x)', 0, 3), Math.PI / 2, 1e-11);
});

test('bisect: swapped bounds work and an exact root at an end is returned as is', () => {
  near(bisect('x - 1', 5, -3), 1, 1e-11);
  assert.equal(bisect('x - 2', 2, 5), 2);
  assert.equal(bisect('x - 5', 2, 5), 5);
});

test('bisect: needs a sign change', () => {
  assert.throws(() => bisect('x^2 + 1', -1, 1), (e) => e instanceof CalcEvalError && /same sign/.test(e.message));
  assert.throws(() => bisect('x', 'a', 1), TypeError);
});

test('bisect: tolerance and maxIterations bound the work', () => {
  assert.ok(Math.abs(bisect('x - 0.3', -1, 3, { tolerance: 0.5 }) - 0.3) <= 0.5);
  near(bisect('x - 0.3', -1, 3, { tolerance: 1e-3 }), 0.3, 1e-3);
  assert.ok(Math.abs(bisect('x - 0.3', -1, 3, { maxIterations: 1 }) - 0.3) <= 1.5);
});

// --------------------------------------------------------------------- newton

test('newton: converges quickly from a nearby guess', () => {
  near(newton('x^2 - 2', 1), Math.SQRT2, 1e-12);
  near(newton('sin(x)', 3), Math.PI, 1e-10);
  near(newton('x^3 - x - 2', 1.5), 1.5213797068045676, 1e-10);
});

test('newton: uses extra variables and works with ASTs', () => {
  near(newton('x^2 - c', 1, { vars: { c: 9 } }), 3, 1e-10);
  near(newton(parse('x^2 - 5'), 2), Math.sqrt(5), 1e-10);
  near(newton('t^2 - 5', 2, { variable: 't' }), Math.sqrt(5), 1e-10);
});

test('newton: reports a zero derivative, non-convergence and unsupported derivatives', () => {
  assert.throws(() => newton('x^2 + 1', 0), /Derivative is zero at x = 0/);
  assert.throws(() => newton('x^2 - 2', 1, { maxIterations: 2 }), /did not converge in 2 steps/);
  assert.throws(() => newton('max(x, 1)', 3), /Cannot differentiate function "max"/);
  const functions = new Map();
  calculate('g(t) = t^2 - 5', {}, functions);
  assert.throws(() => newton('g(x)', 2, { functions }), /Cannot differentiate function "g"/); // use bisect or roots instead
  near(bisect('g(x)', 0, 5, { functions }), Math.sqrt(5), 1e-10);
  assert.throws(() => newton('x', Infinity), TypeError);
});

// ---------------------------------------------------------------------- roots

test('roots: finds every sign change in a range', () => {
  const found = roots('x^2 - 2', { from: -5, to: 5 });
  assert.equal(found.length, 2);
  near(found[0], -Math.SQRT2, 1e-9);
  near(found[1], Math.SQRT2, 1e-9);
});

test('roots: finds several roots in ascending order', () => {
  const found = roots('x^3 - 6*x^2 + 11*x - 6');
  assert.equal(found.length, 3);
  [1, 2, 3].forEach((r, i) => near(found[i], r, 1e-9));
});

test('roots: periodic functions over a range', () => {
  const found = roots('sin(x)', { from: 0, to: 10 });
  assert.equal(found.length, 4);
  [0, Math.PI, 2 * Math.PI, 3 * Math.PI].forEach((r, i) => near(found[i], r, 1e-9));
});

test('roots: poles and missing roots give an empty list', () => {
  assert.deepEqual(roots('1/x'), []);
  assert.deepEqual(roots('x^2 + 1'), []);
  assert.deepEqual(roots('3'), []);
});

test('roots: points where the expression is undefined are skipped', () => {
  const found = roots('sqrt(x) - 1', { from: -5, to: 5 });
  assert.equal(found.length, 1);
  near(found[0], 1, 1e-9);
});

test('roots: parameters, exact zeros at sample points and options', () => {
  const found = roots('x - c', { vars: { c: 2.5 }, from: 0, to: 10 });
  assert.equal(found.length, 1);
  near(found[0], 2.5, 1e-9);
  assert.deepEqual(roots('x', { from: -1, to: 1, samples: 2 }), [0]);
  assert.deepEqual(roots('x^2', { from: -1, to: 1, samples: 2 }), [0]);
  assert.deepEqual(roots('x^2', { from: -1, to: 1, samples: 3 }), []); // a touching root between samples is missed
});

test('roots: invalid options are rejected and other errors propagate', () => {
  assert.throws(() => roots('x', { samples: 0 }), RangeError);
  assert.throws(() => roots('x', { samples: 1.5 }), RangeError);
  assert.throws(() => roots('x', { from: 1, to: 1 }), RangeError);
  assert.throws(() => roots('x + nope'), /Undefined variable "nope"/);
  assert.throws(() => roots('x + c', { vars: { c: 'abc' } }), /Variable "c" is not a finite number/);
  assert.throws(() => roots('x', { from: 2, to: 1 }), RangeError);
  assert.throws(() => roots('x', { from: NaN }), TypeError);
  assert.throws(() => roots('f(x) = x'), TypeError);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...lines) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${lines.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :integrate and :roots use session variables and functions', () => {
  const { code, out, err } = runRepl(
    'p = 3.141592653589793',
    'k = 2',
    'f(x) = k * x',
    ':integrate x^2 from 0 to 3',
    ':integrate sin(x) from 0 to p',
    ':integrate f(x) from 0 to 1',
    ':roots x^2 - 2',
    ':roots sin(x) from 0 to 7',
    ':roots f(x) - 1 from 0 to 10',
    ':roots x^2 + 1',
    ':history',
  );
  assert.equal(code, 0);
  assert.deepEqual(out, [
    'p = 3.14159265358979', 'k = 2', 'defined f(x)',
    '9', '2', '1',
    '-1.414213562, 1.414213562', '0, 3.141592654, 6.283185307', '0.5', '(no roots)',
    '1: p = 3.141592653589793', '2: k = 2', '3: f(x) = k * x',
  ]);
  assert.deepEqual(err, []);
});

test('REPL :integrate and :roots report usage problems and evaluation errors', () => {
  const { code, out, err } = runRepl(':integrate x^2', ':integrate', ':roots', ':integrate 1/x from 0 to 1', ':roots x + nope', ':roots x from 1 to 1');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 6);
  assert.match(err[0], /usage: :integrate <expression> from <a> to <b>/);
  assert.match(err[1], /usage: :integrate/);
  assert.match(err[2], /usage: :roots/);
  assert.match(err[3], /Division by zero/);
  assert.match(err[4], /Undefined variable "nope"/);
  assert.match(err[5], /from must be less than to/);
});

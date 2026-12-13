import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CalcError, Fraction, bisect, compile, findRoots, newton, parse, parseStatement, variables,
} from './calc.mjs';

const close = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);
const closeAll = (actual, expected, eps = 1e-9) => {
  assert.equal(actual.length, expected.length, `${JSON.stringify(actual)} vs ${JSON.stringify(expected)}`);
  expected.forEach((value, i) => close(actual[i], value, eps));
};

// --------------------------------------------------------------- variables

test('variables: sorted, unique, and function names are not variables', () => {
  assert.deepEqual(variables(parse('y*x + max(z, x) + sin(a)')), ['a', 'x', 'y', 'z']);
  assert.deepEqual(variables('b + a + b'), ['a', 'b']);
});

test('variables: none for constants, and strings are accepted', () => {
  assert.deepEqual(variables('1 + 2 * sqrt(16)'), []);
  assert.deepEqual(variables('x^2 + y'), ['x', 'y']);
});

test('variables: a definition excludes its parameters', () => {
  assert.deepEqual(variables(parseStatement('f(x, y) = x*k + y + z')), ['k', 'z']);
  assert.deepEqual(variables('g(x) = x'), []);
});

test('variables: invalid trees and bad source are rejected', () => {
  assert.throws(() => variables({ type: 'bogus' }), /Invalid expression tree/);
  assert.throws(() => variables('1 +'), /Unexpected end of input/);
});

// ----------------------------------------------------------------- compile

test('compile: evaluates repeatedly with different values', () => {
  const f = compile('x^2 + y');
  assert.equal(f({ x: 3, y: 1 }), 10);
  assert.equal(f({ x: 4, y: -6 }), 10);
  assert.equal(f({ x: 0, y: 0 }), 0);
});

test('compile: exposes the variables and the AST', () => {
  const f = compile('a*x + b');
  assert.deepEqual(f.variables, ['a', 'b', 'x']);
  assert.deepEqual(f.ast, parse('a*x + b'));
});

test('compile: syntax errors surface immediately, missing variables on call', () => {
  assert.throws(() => compile('1 +'), /Unexpected end of input/);
  const f = compile('x + y');
  assert.throws(() => f({ x: 1 }), /Undefined variable "y"/);
  assert.throws(() => compile('x', null), TypeError);
});

test('compile: user functions and exact mode', () => {
  const funcs = { double: { params: ['n'], body: parse('n*2') } };
  assert.equal(compile('double(x) + 1', { funcs })({ x: 4 }), 9);
  const exact = compile('0.1 + x', { exact: true })({ x: new Fraction(1n, 5n) });
  assert.equal(exact.toString(), '3/10');
});

// ------------------------------------------------------------------ bisect

test('bisect: finds the square root of 2', () => {
  close(bisect('x^2 - 2', { from: 0, to: 2 }), Math.SQRT2, 1e-9);
});

test('bisect: accepts an equation and a reversed interval', () => {
  close(bisect('x^2 = 2', { from: 0, to: 2 }), Math.SQRT2, 1e-9);
  close(bisect('x - 1', { from: 5, to: 0 }), 1, 1e-9);
});

test('bisect: an endpoint that is a root is returned exactly', () => {
  assert.equal(bisect('x - 1', { from: 1, to: 5 }), 1);
  assert.equal(bisect('x - 5', { from: 1, to: 5 }), 5);
});

test('bisect: a sign-less interval is an error', () => {
  assert.throws(() => bisect('x^2 + 1', { from: 0, to: 2 }), (e) => e instanceof CalcError && /same sign at both ends of \[0, 2\]/.test(e.message));
});

test('bisect: other variable names and extra variables', () => {
  close(bisect('a*t - 6', { variable: 't', from: 0, to: 10, vars: { a: 3 } }), 2, 1e-9);
});

test('bisect: validates its options', () => {
  assert.throws(() => bisect('x', { to: 1 }), /Expected "from" to be a finite number/);
  assert.throws(() => bisect('x', { from: 0, to: NaN }), /Expected "to" to be a finite number/);
  assert.throws(() => bisect('x', { from: -1, to: 1, variable: '1x' }), /Invalid variable name/);
  assert.throws(() => bisect('x', null), TypeError);
  assert.throws(() => bisect('x = 1 = 2', { from: 0, to: 1 }), /exactly one "="/);
});

// ------------------------------------------------------------------ newton

test('newton: finds the square root of 2 quickly and precisely', () => {
  close(newton('x^2 - 2', { guess: 1 }), Math.SQRT2, 1e-12);
});

test('newton: uses derivatives of trig functions', () => {
  close(newton('cos(x) = x', { guess: 1 }), 0.7390851332151607, 1e-12);
});

test('newton: equations, extra variables and other variable names', () => {
  close(newton('x^3 = a', { guess: 2, vars: { a: 27 } }), 3, 1e-9);
  close(newton('t^2 - 9', { variable: 't', guess: -1 }), -3, 1e-9);
});

test('newton: starting on a root returns it immediately', () => {
  assert.equal(newton('x - 4', { guess: 4 }), 4);
});

test('newton: a zero derivative is an error', () => {
  assert.throws(() => newton('x^2 + 1', { guess: 0 }), /The derivative is zero at x = 0/);
});

test('newton: no real root means no convergence', () => {
  assert.throws(() => newton('x^2 + 1', { guess: 2, maxIterations: 30 }), /Did not converge after 30 iterations/);
});

test('newton: functions that cannot be differentiated and bad options', () => {
  assert.throws(() => newton('x^x - 2', { guess: 1.5 }), /Cannot differentiate/);
  assert.throws(() => newton('x', {}), /Expected "guess" to be a finite number/);
  assert.throws(() => newton('x', { guess: Infinity }), /finite number/);
});

// --------------------------------------------------------------- findRoots

test('findRoots: all roots of sin in an interval', () => {
  closeAll(findRoots('sin(x)', { from: 1, to: 10 }), [Math.PI, 2 * Math.PI, 3 * Math.PI]);
});

test('findRoots: a cubic with three integer roots, including ones on sample points', () => {
  closeAll(findRoots('x^3 - 6*x^2 + 11*x - 6', { from: 0, to: 4, steps: 100 }), [1, 2, 3]);
  closeAll(findRoots('x', { from: -1, to: 1, steps: 10 }), [0]);
});

test('findRoots: equations', () => {
  closeAll(findRoots('x^2 = 4', { from: -5, to: 5 }), [-2, 2]);
});

test('findRoots: poles are not roots, and there may be none', () => {
  assert.deepEqual(findRoots('1/x', { from: -1, to: 1 }), []);
  assert.deepEqual(findRoots('x^2 + 1', { from: -5, to: 5 }), []);
  closeAll(findRoots('1/x - 1', { from: -3, to: 3 }), [1]);
});

test('findRoots: validates the interval and steps', () => {
  assert.throws(() => findRoots('x', { from: 1, to: 1 }), /"from" to be less than "to"/);
  assert.throws(() => findRoots('x', { from: 0, to: 1, steps: 0 }), /positive integer/);
  assert.throws(() => findRoots('x', { from: 0, to: 1, steps: 2.5 }), /positive integer/);
  assert.throws(() => findRoots('x', { to: 1 }), /"from" to be a finite number/);
});

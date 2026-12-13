import test from 'node:test';
import assert from 'node:assert/strict';
import { CalcError, Fraction, evaluate, integrate, parse, taylor, taylorSeries, unparse } from './calc.mjs';

const close = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < eps, `${actual} is not within ${eps} of ${expected}`);

// --------------------------------------------------------------- integrate

test('integrate: polynomials', () => {
  close(integrate('x^2', { from: 0, to: 3 }), 9);
  close(integrate('x^3 - 2*x', { from: -1, to: 2 }), 0.75);
  close(integrate('5', { from: 1, to: 4 }), 15);
  close(integrate('x^4', { from: 0, to: 2, tolerance: 1e-14 }), 32 / 5, 1e-12);
});

test('integrate: trigonometric functions, including a full period', () => {
  close(integrate('sin(x)', { from: 0, to: Math.PI }), 2);
  close(integrate('cos(x)', { from: 0, to: Math.PI / 2 }), 1);
  close(integrate('sin(x)', { from: 0, to: 2 * Math.PI }), 0); // must not be fooled by symmetry
  close(integrate('sin(x)^2', { from: 0, to: Math.PI }), Math.PI / 2);
});

test('integrate: roots and reciprocals', () => {
  close(integrate('sqrt(x)', { from: 0, to: 4 }), 16 / 3, 1e-9);
  close(integrate('1/x', { from: 1, to: 2 }), Math.LN2, 1e-9);
  close(integrate('1/(1+x^2)', { from: 0, to: 1 }), Math.PI / 4);
});

test('integrate: reversed bounds negate, equal bounds give 0', () => {
  close(integrate('x', { from: 3, to: 0 }), -4.5);
  assert.equal(integrate('x^2', { from: 2, to: 2 }), 0);
  assert.equal(integrate('1/x', { from: 0, to: 0 }), 0); // nothing is evaluated
});

test('integrate: other variable names and extra variables', () => {
  close(integrate('a*t', { variable: 't', vars: { a: 3 }, from: 0, to: 2 }), 6);
});

test('integrate: user-defined functions and AST input', () => {
  const funcs = { sq: { params: ['n'], body: parse('n^2') } };
  close(integrate('sq(x)', { from: 0, to: 3, funcs }), 9);
  close(integrate(parse('x + 1'), { from: 0, to: 2 }), 4);
});

test('integrate: an undefined point is reported with its location', () => {
  assert.throws(() => integrate('1/x', { from: -1, to: 1 }), (e) => e instanceof CalcError && e.message === 'Division by zero (at x = 0)');
  assert.throws(() => integrate('y', { from: 0, to: 1 }), /Undefined variable "y" \(at x = 0\)/);
});

test('integrate: oscillating integrands still converge', () => {
  close(integrate('sin(20*x)', { from: 0, to: Math.PI }), 0, 1e-8);
  close(integrate('sin(10*x)^2', { from: 0, to: 2 * Math.PI }), Math.PI, 1e-8);
});

test('integrate: validates its options', () => {
  assert.throws(() => integrate('x', { to: 1 }), /Expected "from" to be a finite number/);
  assert.throws(() => integrate('x', { from: 0, to: Infinity }), /Expected "to" to be a finite number/);
  assert.throws(() => integrate('x', { from: 0, to: 1, tolerance: 0 }), /"tolerance" to be a positive number/);
  assert.throws(() => integrate('x', { from: 0, to: 1, maxDepth: 0 }), /"maxDepth" to be an integer from 1 to 60/);
  assert.throws(() => integrate('x', { from: 0, to: 1, variable: '1x' }), /Invalid variable name/);
  assert.throws(() => integrate('x', { from: 0, to: 1, vars: null }), TypeError);
  assert.throws(() => integrate('x', { from: 0, to: 1, funcs: 5 }), TypeError);
  assert.throws(() => integrate('x', null), TypeError);
  assert.throws(() => integrate('x +', { from: 0, to: 1 }), /Unexpected end of input/);
});

// ------------------------------------------------------------------ taylor

test('taylor: sin and cos about 0, exactly', () => {
  assert.equal(taylor('sin(x)'), 'x - x ^ 3 / 6 + x ^ 5 / 120');
  assert.equal(taylor('sin(x)', { order: 3 }), 'x - x ^ 3 / 6');
  assert.equal(taylor('cos(x)', { order: 4 }), '1 - x ^ 2 / 2 + x ^ 4 / 24');
  assert.equal(taylor('-sin(x)', { order: 3 }), '-x + x ^ 3 / 6');
});

test('taylor: sqrt(1 + x)', () => {
  assert.equal(taylor('sqrt(1+x)', { order: 3 }), '1 + x / 2 - x ^ 2 / 8 + x ^ 3 / 16');
});

test('taylor: a polynomial is reproduced, with zero terms dropped', () => {
  assert.equal(taylor('x^3 + 2*x'), '2 * x + x ^ 3');
  assert.equal(taylor('x^3 + 2*x', { order: 2 }), '2 * x');
  assert.equal(taylor('3*x^2 - x + 7'), '7 - x + 3 * x ^ 2');
});

test('taylor: expansion about another point', () => {
  assert.equal(taylor('x^2', { at: 1, order: 3 }), '1 + 2 * (x - 1) + (x - 1) ^ 2');
  assert.equal(taylor('x^2', { at: -2, order: 2 }), '4 - 4 * (x + 2) + (x + 2) ^ 2');
  assert.equal(taylor('x^2', { at: 0.5, order: 2 }), '1 / 4 + (x - 1 / 2) + (x - 1 / 2) ^ 2');
  assert.equal(taylor('x^2', { at: new Fraction(1n, 3n), order: 1 }), '1 / 9 + 2 * (x - 1 / 3) / 3');
});

test('taylor: constants, order 0 and the zero polynomial', () => {
  assert.equal(taylor('5', { order: 3 }), '5');
  assert.equal(taylor('0'), '0');
  assert.equal(taylor('cos(x)', { order: 0 }), '1');
  assert.equal(taylor('sin(x)', { order: 0 }), '0');
});

test('taylor: other variables and extra variables', () => {
  assert.equal(taylor('t^2', { variable: 't', order: 2 }), 't ^ 2');
  assert.equal(taylor('a*t^2 + b', { variable: 't', vars: { a: 3, b: 1 }, order: 2 }), '1 + 3 * t ^ 2');
  assert.equal(taylor('a*x^2', { vars: { a: new Fraction(1n, 2n) }, order: 2 }), 'x ^ 2 / 2');
});

test('taylor: huge factorials stay exact', () => {
  const text = taylor('cos(x)', { order: 20 });
  assert.ok(text.endsWith(' + x ^ 20 / 2432902008176640000'), text);
  assert.ok(text.includes(' - x ^ 18 / 6402373705728000 + '));
});

test('taylor: the polynomial evaluates exactly in exact mode', () => {
  const series = taylorSeries(parse('sin(x)'), { order: 5 });
  const value = evaluate(series, { x: new Fraction(1n, 10n) }, {}, { exact: true });
  assert.equal(value.toString(), '1198001/12000000');
});

test('taylor: the polynomial approximates the function near the expansion point', () => {
  const cases = [
    ['sin(x)', 0, 7], ['cos(x)', 0, 6], ['sqrt(1+x)', 0, 5], ['1/(1-x)', 0, 6], ['x^3 - x', 0, 4],
  ];
  for (const [src, at, order] of cases) {
    const series = taylorSeries(parse(src), { at, order });
    for (const x of [-0.1, 0.05, 0.1]) {
      close(evaluate(series, { x }), evaluate(parse(src), { x }), 1e-6);
    }
  }
  const around = taylorSeries(parse('sin(x)'), { at: 1, order: 6, exact: false });
  close(evaluate(around, { x: 1.1 }), Math.sin(1.1), 1e-8);
});

test('taylor: floating point coefficients allow points where sin has no exact value', () => {
  assert.equal(
    taylor('sin(x)', { at: 1, order: 2, exact: false }),
    '0.841470984808 + 0.540302305868 * (x - 1) - 0.420735492404 * (x - 1) ^ 2',
  );
  assert.throws(() => taylor('sin(x)', { at: 1 }), /"sin\(1\)" has no exact rational value/);
});

test('taylor: print options are passed through and the text parses back', () => {
  assert.equal(taylor('sin(x)', { order: 3, printOptions: { compact: true } }), 'x-x^3/6');
  const text = taylor('sqrt(1+x)', { order: 4 });
  const value = evaluate(parse(text), { x: new Fraction(1n, 4n) }, {}, { exact: true });
  assert.equal(value.toString(), evaluate(taylorSeries(parse('sqrt(1+x)'), { order: 4 }), { x: new Fraction(1n, 4n) }, {}, { exact: true }).toString());
  assert.equal(unparse(taylorSeries(parse('x'), {})), 'x');
});

test('taylor: errors', () => {
  assert.throws(() => taylor('x^x'), /Cannot differentiate/);
  assert.throws(() => taylor('max(x, 1)'), /Cannot differentiate a call to "max"/);
  assert.throws(() => taylor('1/x'), /Division by zero/);
  assert.throws(() => taylor('x', { order: -1 }), /"order" to be an integer from 0 to 20/);
  assert.throws(() => taylor('x', { order: 21 }), CalcError);
  assert.throws(() => taylor('x', { order: 2.5 }), CalcError);
  assert.throws(() => taylor('x', { at: Infinity }), /"at" to be a finite number/);
  assert.throws(() => taylor('x', { at: 'one' }), /"at" to be a finite number/);
  assert.throws(() => taylor('x', { variable: '1x' }), /Invalid variable name/);
  assert.throws(() => taylor('x', { vars: null }), TypeError);
  assert.throws(() => taylor('y'), /Undefined variable "y"/);
  assert.throws(() => taylor('x +'), /Unexpected end of input/);
});

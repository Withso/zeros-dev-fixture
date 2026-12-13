import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CalcError, Fraction, calc, derivative, differentiate, evaluate, parse, simplify, unparse,
} from './calc.mjs';

const simp = (src) => unparse(simplify(parse(src)));
const d = (src, variable) => derivative(src, variable);

// ---------------------------------------------------------------- simplify

test('simplify: identity terms disappear', () => {
  for (const src of ['x+0', '0+x', 'x-0', 'x*1', '1*x', 'x/1', 'x^1', '(x)']) {
    assert.equal(simp(src), 'x', src);
  }
});

test('simplify: zero and one rules', () => {
  assert.equal(simp('x*0'), '0');
  assert.equal(simp('0*x'), '0');
  assert.equal(simp('x^0'), '1');
  assert.equal(simp('1^x'), '1');
  assert.equal(simp('0-x'), '-x');
  assert.equal(simp('0/5'), '0');
  assert.equal(simp('0/y'), '0 / y'); // y could be zero, so this is left alone
});

test('simplify: exact integer arithmetic is folded', () => {
  assert.equal(simp('2+3'), '5');
  assert.equal(simp('2*3*4'), '24');
  assert.equal(simp('7-10'), '-3');
  assert.equal(simp('6/3'), '2');
  assert.equal(simp('2^10'), '1024');
  assert.equal(simp('(1+2)*(3+4)'), '21');
  assert.equal(simp('x*(2+3)'), 'x * 5');
});

test('simplify: inexact arithmetic is not folded', () => {
  assert.equal(simp('1/3'), '1 / 3');
  assert.equal(simp('7/2'), '7 / 2');
  assert.equal(simp('0.1+0.2'), '0.1 + 0.2');
  assert.equal(simp('2^-1'), '2 ^ -1');
  assert.equal(simp('2^100'), '2 ^ 100');
  assert.equal(simp('123456789012345678901234567890+1'), '123456789012345678901234567890 + 1');
});

test('simplify: double negation and sign pulling', () => {
  assert.equal(simp('--x'), 'x');
  assert.equal(simp('-+x'), '-x');
  assert.equal(simp('x+-y'), 'x - y');
  assert.equal(simp('x--y'), 'x + y');
  assert.equal(simp('-x*y'), '-(x * y)');
  assert.equal(simp('x*-y'), '-(x * y)');
  assert.equal(simp('-x/y'), '-(x / y)');
  assert.equal(simp('(-2)*x'), '-2 * x');
  assert.equal(simp('-1*x'), '-x');
});

test('simplify: constant factors are regrouped', () => {
  assert.equal(simp('3*(4*x)'), '12 * x');
  assert.equal(simp('2*(3*(4*x))'), '24 * x');
  assert.equal(simp('2*(y*x)'), '2 * (y * x)');
});

test('simplify: works inside calls and definitions, keeps literal text, does not mutate', () => {
  assert.equal(simp('max(x*1, 2+3)'), 'max(x, 5)');
  assert.equal(simp('x*1 + 2.50'), 'x + 2.50');
  const ast = parse('x*1 + 0');
  const copy = structuredClone(ast);
  simplify(ast);
  assert.deepEqual(ast, copy);
  assert.equal(unparse(simplify({ type: 'define', name: 'f', params: ['x'], body: parse('x*1+0') })), 'f(x) = x');
  assert.throws(() => simplify({ type: 'bogus' }), /Invalid expression tree/);
});

test('simplify: never changes the value', () => {
  const vars = { x: 3, y: -2, z: 0.5 };
  for (const src of [
    'x*1+0*y', '2*(3*x)-x', '-x*y+z', 'x--y', '(x+0)^1*2', 'x/1-0', '2^10-x', '1^x+0^1', 'sqrt(x*1)^2',
    '-(-x)*-y', '(2+3)*x/(1+1)', 'z*0+x*(y+0)',
  ]) {
    const before = calc(src, vars);
    const after = calc(unparse(simplify(parse(src))), vars);
    assert.ok(Math.abs(before - after) < 1e-12, `${src}: ${before} vs ${after}`);
  }
});

// ----------------------------------------------------------- differentiate

test('derivative: constants and other variables are 0, the variable is 1', () => {
  assert.equal(d('5'), '0');
  assert.equal(d('x'), '1');
  assert.equal(d('y'), '0');
  assert.equal(d('y*z+3'), '0');
  assert.equal(d('x', 'y'), '0');
});

test('derivative: sums, differences and unary minus', () => {
  assert.equal(d('x+x'), '2');
  assert.equal(d('x-5'), '1');
  assert.equal(d('-x'), '-1');
  assert.equal(d('x^2 + 3*x'), '2 * x + 3');
  assert.equal(d('7 - x^2'), '-(2 * x)');
});

test('derivative: power rule', () => {
  assert.equal(d('x^2'), '2 * x');
  assert.equal(d('x^3'), '3 * x ^ 2');
  assert.equal(d('x^1'), '1');
  assert.equal(d('3*x^3'), '9 * x ^ 2');
  assert.equal(d('x^n'), 'n * x ^ (n - 1)');
});

test('derivative: product rule', () => {
  assert.equal(d('x*sin(x)'), 'sin(x) + x * cos(x)');
  assert.equal(d('3*x'), '3');
  assert.equal(d('y*x'), 'y');
});

test('derivative: quotient rule', () => {
  assert.equal(d('1/x'), '-1 / x ^ 2');
  assert.equal(d('x/2'), '1 / 2');
  assert.equal(d('x/y'), '1 / y');
});

test('derivative: chain rule', () => {
  assert.equal(d('(x+1)^2'), '2 * (x + 1)');
  assert.equal(d('sin(2*x)'), 'cos(2 * x) * 2');
  assert.equal(d('cos(x^2)'), '-(sin(x ^ 2) * (2 * x))');
  assert.equal(d('sin(x)^2'), '2 * sin(x) * cos(x)');
});

test('derivative: sin, cos and sqrt', () => {
  assert.equal(d('sin(x)'), 'cos(x)');
  assert.equal(d('cos(x)'), '-sin(x)');
  assert.equal(d('sqrt(x)'), '1 / (2 * sqrt(x))');
  assert.equal(d('sin(y)'), '0');
});

test('derivative: with respect to another variable', () => {
  assert.equal(d('x*y + y^2', 'y'), 'x + 2 * y');
  assert.equal(d('x*y + y^2'), 'y');
  assert.equal(d('a*t^2 + b*t + c', 't'), 'a * (2 * t) + b');
});

test('derivative: repeated differentiation', () => {
  assert.equal(d(d('x^3')), '6 * x');
  assert.equal(d(d(d('x^3'))), '6');
  assert.equal(d(d(d(d('x^3')))), '0');
  assert.equal(d(d('sin(x)')), '-sin(x)');
  assert.equal(d(d(d('sin(x)'))), '-cos(x)');
});

test('derivative: matches a numeric finite-difference estimate', () => {
  const sources = [
    'x^3 - 2*x', 'sin(x)*cos(x)', 'x/(1+x^2)', 'sqrt(x^2+1)', '(x+1)^3/(x+2)', 'sin(cos(x))',
    '2*x^4 - x^2 + 7', '-x^2 + 3*x', 'x*sqrt(x+5)', '1/(x^2+1)', 'sin(x)^2', 'x^2*x^3', 'cos(3*x)/x',
  ];
  const h = 1e-6;
  for (const src of sources) {
    const ast = parse(src);
    const exact = differentiate(ast, 'x');
    for (const x of [0.5, 1.3, 2.2]) {
      const numeric = (evaluate(ast, { x: x + h }) - evaluate(ast, { x: x - h })) / (2 * h);
      const symbolic = evaluate(exact, { x });
      assert.ok(Math.abs(numeric - symbolic) < 1e-5 * Math.max(1, Math.abs(symbolic)), `${src} at ${x}: ${symbolic} vs ${numeric}`);
    }
  }
});

test('derivative: the result is an AST that evaluates, and the input is untouched', () => {
  const ast = parse('x^2 + y');
  const copy = structuredClone(ast);
  const result = differentiate(ast);
  assert.deepEqual(ast, copy);
  assert.equal(evaluate(result, { x: 3 }), 6);
  assert.deepEqual(parse(unparse(result)), result);
});

test('derivative: results evaluate exactly in exact mode', () => {
  const result = differentiate(parse('x^3 + 0.1*x'));
  const value = evaluate(result, { x: new Fraction(1n, 3n) }, {}, { exact: true });
  assert.equal(value.toString(), '13/30');
});

test('derivative: output formatting options are passed through', () => {
  assert.equal(derivative('x^3', 'x', { compact: true }), '3*x^2');
});

// ------------------------------------------------------------------ errors

test('derivative: exponents that depend on the variable are rejected', () => {
  assert.throws(() => d('x^x'), (e) => e instanceof CalcError && /exponent depends on "x"/.test(e.message));
  assert.throws(() => d('2^x'), /Cannot differentiate "2 \^ x"/);
  assert.equal(d('2^y'), '0');
});

test('derivative: unsupported functions are rejected only when they depend on the variable', () => {
  assert.throws(() => d('max(x, 1)'), /Cannot differentiate a call to "max"/);
  assert.throws(() => d('f(x) + 1'), /Cannot differentiate a call to "f"/);
  assert.equal(d('max(y, 1) + x'), '1');
  assert.equal(d('f(y)'), '0');
});

test('derivative: invalid arguments', () => {
  assert.throws(() => differentiate(parse('x'), '1x'), /Invalid variable name/);
  assert.throws(() => differentiate(parse('x'), 5), CalcError);
  assert.throws(() => differentiate({ type: 'define', name: 'f', params: ['x'], body: parse('x') }), /function definition/);
  assert.throws(() => differentiate({ type: 'bogus' }), /Invalid expression tree/);
  assert.throws(() => differentiate({ type: 'call', name: 'sin', args: [parse('x'), parse('x')] }), /expects 1 argument but got 2/);
  assert.throws(() => derivative('x +'), /Unexpected end of input/);
});

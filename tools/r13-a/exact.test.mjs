import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CalcError, Calculator, Fraction, calc, evaluate, parse } from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const exact = { exact: true };
const ex = (src, vars = {}, funcs = {}) => calc(src, vars, funcs, exact).toString();
const frac = (n, d = 1n) => new Fraction(BigInt(n), BigInt(d));

function repl(args, lines) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [REPL, ...args], {
    input: lines.join('\n') + '\n',
    encoding: 'utf8',
  });
  return { status, out: stdout.split('\n').filter(Boolean), err: stderr.split('\n').filter(Boolean) };
}

// ------------------------------------------------------------- Fraction

test('Fraction: normalizes sign and reduces to lowest terms', () => {
  const f = new Fraction(6n, -4n);
  assert.equal(f.numerator, -3n);
  assert.equal(f.denominator, 2n);
  assert.equal(new Fraction(0n, 7n).toString(), '0');
  assert.equal(new Fraction(0n, -7n).denominator, 1n);
  assert.equal(new Fraction(10n, 5n).toString(), '2');
  assert.ok(Object.isFrozen(f));
});

test('Fraction: rejects a zero denominator and non-BigInt arguments', () => {
  assert.throws(() => new Fraction(1n, 0n), RangeError);
  assert.throws(() => new Fraction(1, 2), TypeError);
  assert.throws(() => new Fraction('1', 2n), TypeError);
});

test('Fraction: exact + - * /', () => {
  assert.equal(frac(1, 3).add(frac(1, 6)).toString(), '1/2');
  assert.equal(frac(1, 2).sub(frac(1, 3)).toString(), '1/6');
  assert.equal(frac(2, 3).mul(frac(3, 4)).toString(), '1/2');
  assert.equal(frac(1, 2).div(frac(1, 4)).toString(), '2');
  assert.equal(frac(1, 3).add(1).toString(), '4/3');
  assert.equal(frac(3, 4).neg().toString(), '-3/4');
  assert.equal(frac(-3, 4).abs().toString(), '3/4');
});

test('Fraction: dividing by zero throws RangeError', () => {
  assert.throws(() => frac(1, 2).div(frac(0)), RangeError);
  assert.throws(() => frac(0).inverse(), RangeError);
});

test('Fraction: integer powers, including zero and negative exponents', () => {
  assert.equal(frac(2, 3).pow(3).toString(), '8/27');
  assert.equal(frac(2).pow(-3).toString(), '1/8');
  assert.equal(frac(-2, 3).pow(-3n).toString(), '-27/8');
  assert.equal(frac(5, 7).pow(0).toString(), '1');
  assert.equal(frac(0).pow(0).toString(), '1');
  assert.throws(() => frac(0).pow(-1), RangeError);
  assert.throws(() => frac(2).pow(0.5), TypeError);
});

test('Fraction: comparison, sign and predicates', () => {
  assert.equal(frac(1, 3).compare(frac(1, 2)), -1);
  assert.equal(frac(1, 2).compare(frac(2, 4)), 0);
  assert.equal(frac(3, 2).compare(frac(1)), 1);
  assert.ok(frac(2, 6).equals(frac(1, 3)));
  assert.equal(frac(-1, 3).sign(), -1);
  assert.equal(frac(0).sign(), 0);
  assert.ok(frac(4, 2).isInteger() && !frac(1, 2).isInteger());
  assert.ok(frac(0).isZero() && !frac(1, 99).isZero());
});

test('Fraction: from and parse', () => {
  assert.equal(Fraction.from(0.1).toString(), '1/10');
  assert.equal(Fraction.from(-2.5).toString(), '-5/2');
  assert.equal(Fraction.from(5n).toString(), '5');
  assert.equal(Fraction.from(' 3/4 ').toString(), '3/4');
  assert.equal(Fraction.parse('6 / 4').toString(), '3/2');
  assert.equal(Fraction.parse('1.25').toString(), '5/4');
  assert.equal(Fraction.parse('.5').toString(), '1/2');
  assert.equal(Fraction.parse('1e3').toString(), '1000');
  assert.equal(Fraction.parse('2.5e-2').toString(), '1/40');
  assert.equal(Fraction.parse('-0.125').toString(), '-1/8');
  assert.throws(() => Fraction.parse('abc'), SyntaxError);
  assert.throws(() => Fraction.parse('1/0'), RangeError);
  assert.throws(() => Fraction.from(NaN), RangeError);
  assert.throws(() => Fraction.from(Infinity), RangeError);
  assert.throws(() => Fraction.from({}), TypeError);
});

test('Fraction: toString and toNumber, even for huge values', () => {
  assert.equal(frac(-7, 2).toString(), '-7/2');
  assert.equal(frac(1, 4).toNumber(), 0.25);
  assert.equal(frac(-3, 2).toNumber(), -1.5);
  const huge = new Fraction(10n ** 400n, 10n ** 399n * 4n);
  assert.equal(huge.toNumber(), 2.5);
  assert.equal(new Fraction(10n ** 400n).toNumber(), Infinity);
});

// ------------------------------------------------------ exact evaluation

test('exact: decimal literals are exact, unlike floating point', () => {
  assert.equal(ex('0.1 + 0.2'), '3/10');
  assert.notEqual(calc('0.1 + 0.2'), 0.3);
  assert.equal(typeof calc('0.1 + 0.2'), 'number');
  assert.ok(calc('0.1 + 0.2', {}, {}, exact) instanceof Fraction);
});

test('exact: fractions come out in lowest terms', () => {
  assert.equal(ex('1/3 * 3'), '1');
  assert.equal(ex('1/3 + 1/6'), '1/2');
  assert.equal(ex('7/2'), '7/2');
  assert.equal(ex('6/4'), '3/2');
  assert.equal(ex('1/3 - 1/3'), '0');
});

test('exact: precedence and associativity are unchanged', () => {
  assert.equal(ex('1 + 2 * 3'), '7');
  assert.equal(ex('10 - 4 - 3'), '3');
  assert.equal(ex('100 / 10 / 5'), '2');
  assert.equal(ex('2 ^ 3 ^ 2'), '512');
  assert.equal(ex('-2 ^ 2'), '-4');
  assert.equal(ex('(1 + 2) / (3 - 6)'), '-1');
  assert.equal(ex('--1/2'), '1/2');
  assert.equal(ex('+3/4'), '3/4');
  assert.equal(ex('max(min(1, 2), 1/2) ^ 2 + 1/4'), '5/4');
});

test('exact: integer powers, negative exponents and 0^0', () => {
  assert.equal(ex('2 ^ -3'), '1/8');
  assert.equal(ex('(2/3) ^ 3'), '8/27');
  assert.equal(ex('(-2) ^ 3'), '-8');
  assert.equal(ex('0 ^ 0'), '1');
  assert.equal(ex('(1/2) ^ -2'), '4');
});

test('exact: literals beyond double precision stay exact', () => {
  assert.equal(ex('123456789012345678901234567890 + 1'), '123456789012345678901234567891');
  assert.equal(ex('0.1234567890123456789 * 10 ^ 19'), '1234567890123456789');
  assert.equal(ex('1e3 + 2.5e-2'), '40001/40');
  assert.equal(ex('1e30 + 1'), '1000000000000000000000000000001');
});

test('exact: large results do not lose precision', () => {
  assert.equal(ex('2 ^ 100'), '1267650600228229401496703205376');
  assert.equal(ex('(2 ^ 100 + 1) / 2 ^ 100 - 1'), '1/1267650600228229401496703205376');
});

test('exact: sqrt is exact for rational squares and errors otherwise', () => {
  assert.equal(ex('sqrt(16)'), '4');
  assert.equal(ex('sqrt(9/4)'), '3/2');
  assert.equal(ex('sqrt(0.25)'), '1/2');
  assert.equal(ex('sqrt(0)'), '0');
  assert.throws(() => ex('sqrt(2)'), /"sqrt\(2\)" has no exact rational value/);
  assert.throws(() => ex('sqrt(-4)'), /has no exact rational value/);
});

test('exact: min, max, sin(0) and cos(0)', () => {
  assert.equal(ex('max(1/3, 0.3, 1/4)'), '1/3');
  assert.equal(ex('min(1/3, 0.3, 1/4)'), '1/4');
  assert.equal(ex('max(7)'), '7');
  assert.equal(ex('sin(0)'), '0');
  assert.equal(ex('cos(0)'), '1');
  assert.throws(() => ex('sin(1)'), /"sin\(1\)" has no exact rational value/);
  assert.throws(() => ex('cos(1/2)'), /has no exact rational value/);
});

test('exact: hand-built AST nodes without raw text fall back to their number value', () => {
  assert.equal(evaluate({ type: 'num', value: 0.5 }, {}, {}, exact).toString(), '1/2');
  assert.equal(evaluate({ type: 'binary', op: '+', left: { type: 'num', value: 0.1 }, right: { type: 'num', value: 0.2 } }, {}, {}, exact).toString(), '3/10');
  assert.throws(() => evaluate({ type: 'num', value: NaN }, {}, {}, exact), CalcError);
  assert.throws(() => evaluate(parse('1'), {}, {}, null), TypeError);
});

test('exact: errors for division by zero, non-integer and oversized exponents', () => {
  assert.throws(() => ex('1 / 0'), /Division by zero/);
  assert.throws(() => ex('1 / (1/2 - 1/2)'), /Division by zero/);
  assert.throws(() => ex('0 ^ -1'), /Division by zero/);
  assert.throws(() => ex('2 ^ 0.5'), /Exact mode only supports integer exponents \(got 1\/2\)/);
  assert.throws(() => ex('2 ^ 10001'), /too large for exact mode \(limit 10000\)/);
  assert.throws(() => ex('1e10001'), (e) => e instanceof CalcError && /too large/.test(e.message));
});

test('exact: variables accept numbers, BigInts and Fractions; functions and Calculator work', () => {
  assert.equal(ex('x + y + z', { x: 0.1, y: 2n, z: frac(1, 3) }), '73/30');
  assert.throws(() => ex('x', { x: '5' }), /Variable "x" is not a number/);
  assert.throws(() => ex('x', { x: Infinity }), /Variable "x" is not a number/);
  assert.throws(() => calc('x', { x: frac(1, 2) }), /Variable "x" is not a number/);

  const c = new Calculator({}, exact);
  assert.equal(c.run('f(x) = x / 3'), undefined);
  assert.equal(c.run('f(1) + f(2)').toString(), '1');
  assert.ok(c.run('f(1)') instanceof Fraction);
  assert.equal(new Calculator().run('f(x) = x'), undefined);
});

// ------------------------------------------------------------ REPL --exact

test('repl --exact: prints fractions', () => {
  const { status, out, err } = repl(['--exact'], ['1/3 + 1/6', '0.1 + 0.2', '2 ^ 100', 'sqrt(9/4)']);
  assert.equal(status, 0);
  assert.deepEqual(out, ['1/2', '3/10', '1267650600228229401496703205376', '3/2']);
  assert.deepEqual(err, []);
});

test('repl --exact: variables, ans and :vars hold exact values', () => {
  const { out } = repl(['--exact'], ['x = 1/3', 'x * 3', 'ans + 1/2', 'y = 0.25', ':vars']);
  assert.deepEqual(out, ['x = 1/3', '1', '3/2', 'y = 1/4', 'ans = 1/4', 'x = 1/3', 'y = 1/4']);
});

test('repl --exact: user-defined functions', () => {
  const { out } = repl(['--exact'], ['f(x) = x / 3', 'g(a, b) = f(a) + f(b)', 'f(1)', 'g(1, 2)']);
  assert.deepEqual(out, ['defined f(x)', 'defined g(a, b)', '1/3', '1']);
});

test('repl --exact: errors go to stderr and the session continues', () => {
  const { status, out, err } = repl(['--exact'], ['sqrt(2)', '2 ^ 0.5', '1 / 0', '1/4']);
  assert.equal(status, 0);
  assert.deepEqual(out, ['1/4']);
  assert.deepEqual(err, [
    'error: "sqrt(2)" has no exact rational value',
    'error: Exact mode only supports integer exponents (got 1/2)',
    'error: Division by zero',
  ]);
});

test('repl without --exact still uses rounded floating point', () => {
  const { out } = repl([], ['0.1 + 0.2', '1 / 3', 'sqrt(2)']);
  assert.deepEqual(out, ['0.3', '0.333333333333', '1.41421356237']);
});

test('repl: unknown options exit 1 with a usage message', () => {
  const { status, out, err } = repl(['--exacct'], ['1 + 1']);
  assert.equal(status, 1);
  assert.deepEqual(out, []);
  assert.deepEqual(err, ['error: unknown option "--exacct"', 'usage: node repl.mjs [--exact]']);
});

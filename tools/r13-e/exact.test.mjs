import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  Fraction,
  FractionError,
  calculate,
  evaluate,
  parse,
  BUILTIN_FUNCTIONS,
  EvaluationError,
  ParseError,
  TokenizeError,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const F = (n, d = 1n) => new Fraction(BigInt(n), BigInt(d));

// Evaluates in exact mode and returns the result as a string such as '3/10'.
const ex = (src, vars = {}, functions = new Map()) => calculate(src, vars, functions, { exact: true }).toString();

const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

// ---------------------------------------------------------------------------
// Fraction
// ---------------------------------------------------------------------------

test('Fraction normalizes to lowest terms with a positive denominator and is immutable', () => {
  const half = new Fraction(2n, 4n);
  assert.equal(half.num, 1n);
  assert.equal(half.den, 2n);
  assert.equal(new Fraction(3n, -6n).toString(), '-1/2');
  assert.equal(new Fraction(0n, -5n).toString(), '0');
  assert.equal(new Fraction(10n, 5n).toString(), '2');
  assert.equal(new Fraction(7n).toString(), '7');
  assert.ok(Object.isFrozen(half));
  assert.ok(half.equals(new Fraction(50n, 100n)));
});

test('Fraction rejects a zero denominator and non-BigInt parts', () => {
  assert.throws(() => new Fraction(1n, 0n), FractionError);
  assert.ok(new FractionError('x') instanceof RangeError);
  assert.throws(() => new Fraction(1, 2), TypeError);
  assert.throws(() => new Fraction(1n, 2), TypeError);
});

test('Fraction.from converts BigInts, numbers and strings exactly', () => {
  const asString = (v) => Fraction.from(v).toString();
  assert.equal(asString(5n), '5');
  assert.equal(asString(0.1), '1/10');
  assert.equal(asString(-2.5), '-5/2');
  assert.equal(asString(1e21), '1000000000000000000000');
  assert.equal(asString(1.5e-7), '3/20000000');
  assert.equal(asString('3/4'), '3/4');
  assert.equal(asString('  -6/8 '), '-3/4');
  assert.equal(asString('-0.25'), '-1/4');
  assert.equal(asString('1e3'), '1000');
  assert.equal(asString('2.5E-2'), '1/40');
  assert.equal(asString('.5'), '1/2');
  assert.equal(asString('5.'), '5');
  const f = F(1, 3);
  assert.equal(Fraction.from(f), f);
  for (const bad of [NaN, Infinity, 'abc', '', '.', '1/', {}, null, undefined]) {
    assert.throws(() => Fraction.from(bad), TypeError, String(bad));
  }
  assert.throws(() => Fraction.from('1/0'), FractionError);
  assert.throws(() => Fraction.from('1e99999'), FractionError);
});

test('Fraction arithmetic is exact', () => {
  assert.equal(F(1, 3).add(F(1, 6)).toString(), '1/2');
  assert.equal(F(1, 2).sub(F(3, 4)).toString(), '-1/4');
  assert.equal(F(2, 3).mul(F(3, 4)).toString(), '1/2');
  assert.equal(F(1, 2).div(F(3, 4)).toString(), '2/3');
  assert.equal(F(3, 4).neg().toString(), '-3/4');
  assert.equal(F(1, 10).add('0.2').toString(), '3/10');
  assert.equal(F(1, 3).add(1).toString(), '4/3');
  assert.throws(() => F(1, 2).div(F(0)), (err) => err instanceof FractionError && /division by zero/.test(err.message));
});

test('Fraction.pow handles integer exponents exactly, including huge results', () => {
  assert.equal(F(2, 3).pow(3).toString(), '8/27');
  assert.equal(F(2).pow(-3).toString(), '1/8');
  assert.equal(F(5).pow(0).toString(), '1');
  assert.equal(F(0).pow(0).toString(), '1');
  assert.equal(F(0).pow(5).toString(), '0');
  assert.equal(F(-2).pow(3).toString(), '-8');
  assert.equal(F(2).pow(200).toString(), (2n ** 200n).toString());
  assert.throws(() => F(0).pow(-1), /zero to a negative power/);
});

test('Fraction.pow takes fractional exponents only when the root is exact, and guards size', () => {
  assert.equal(F(4, 9).pow(F(1, 2)).toString(), '2/3');
  assert.equal(F(8).pow(F(2, 3)).toString(), '4');
  assert.equal(F(16).pow(F(-1, 4)).toString(), '1/2');
  assert.throws(() => F(2).pow(F(1, 2)), /not a rational number/);
  assert.throws(() => F(-8).pow(F(1, 3)), /not a real number/);
  assert.throws(() => F(2).pow(10_001), /exponent too large/);
  assert.throws(() => new Fraction(2n ** 100n).pow(10_000), /result too large/);
  assert.equal(F(9, 4).sqrt().toString(), '3/2');
  assert.throws(() => F(2).sqrt(), /sqrt\(2\) is not a rational number/);
  assert.throws(() => F(-4).sqrt(), /sqrt\(-4\) is not a real number/);
});

test('Fraction comparison orders values by magnitude', () => {
  assert.equal(F(1, 3).cmp(F(2, 6)), 0);
  assert.equal(F(1, 3).cmp(F(1, 2)), -1);
  assert.equal(F(1, 2).cmp(F(1, 3)), 1);
  assert.equal(F(-1, 2).cmp(F(1, 3)), -1);
  assert.ok(F(2, 4).equals(F(1, 2)));
  assert.ok(!F(1, 2).equals(F(1, 3)));
  const sorted = [F(1, 2), F(-3), F(1, 3), F(7, 4)].sort((a, b) => a.cmp(b)).map(String);
  assert.deepEqual(sorted, ['-3', '1/3', '1/2', '7/4']);
});

test('Fraction.toNumber returns the nearest double, even for enormous parts', () => {
  assert.equal(F(1, 3).toNumber(), 1 / 3);
  assert.equal(F(-1, 4).toNumber(), -0.25);
  assert.equal(F(0).toNumber(), 0);
  assert.ok(Math.abs(new Fraction(10n ** 400n, 10n ** 399n).toNumber() - 10) < 1e-9);
  assert.equal(new Fraction(10n ** 400n).toNumber(), Infinity);
  assert.equal(new Fraction(1n, 10n ** 400n).toNumber(), 0);
});

// ---------------------------------------------------------------------------
// Exact mode in the calculator
// ---------------------------------------------------------------------------

test('exact mode removes floating-point error: 0.1 + 0.2 is 3/10', () => {
  assert.equal(ex('0.1 + 0.2'), '3/10');
  assert.equal(ex('0.1 * 3'), '3/10');
  assert.equal(ex('1 - 0.9'), '1/10');
});

test('exact mode follows the same precedence and associativity rules', () => {
  assert.equal(ex('1/3 + 1/6'), '1/2');
  assert.equal(ex('2 + 3 * 4 ^ 2 / 8 - 1'), '7');
  assert.equal(ex('10 - 3 - 2'), '5');
  assert.equal(ex('100 / 10 / 5'), '2');
  assert.equal(ex('-2 ^ 2'), '-4');
  assert.equal(ex('2 ^ 3 ^ 2'), '512');
  assert.equal(ex('7 / 2 * 2'), '7');
  assert.equal(ex('(1 + 2) / (3 + 4)'), '3/7');
});

test('exact mode keeps every digit of big and long literals', () => {
  assert.equal(ex('12345678901234567890 + 1'), '12345678901234567891');
  assert.equal(ex('0.1234567890123456789 * 10 ^ 19'), '1234567890123456789');
  assert.equal(ex('99999999999999999999 * 99999999999999999999'), (99999999999999999999n ** 2n).toString());
});

test('exact mode reads exponent and bare-decimal literals', () => {
  assert.equal(ex('1e3'), '1000');
  assert.equal(ex('2.5e-2'), '1/40');
  assert.equal(ex('.5 + 1.'), '3/2');
  assert.equal(ex('1e-3 * 1000'), '1');
});

test('exact mode powers: integer exponents, exact roots, and rejected cases', () => {
  assert.equal(ex('2 ^ 10'), '1024');
  assert.equal(ex('2 ^ -2'), '1/4');
  assert.equal(ex('(2/3) ^ 3'), '8/27');
  assert.equal(ex('4 ^ 0.5'), '2');
  assert.equal(ex('8 ^ (2/3)'), '4');
  assert.equal(ex('0 ^ 0'), '1');
  assert.throws(() => ex('2 ^ 0.5'), (err) => err instanceof EvaluationError && /2 \^ \(1\/2\) is not a rational number/.test(err.message));
  assert.throws(() => ex('(-8) ^ (1/3)'), /not a real number/);
  assert.throws(() => ex('0 ^ -1'), /zero to a negative power/);
  assert.throws(() => ex('2 ^ 100000'), EvaluationError);
});

test('exact mode sqrt succeeds only for perfect squares', () => {
  assert.equal(ex('sqrt(16)'), '4');
  assert.equal(ex('sqrt(9/4)'), '3/2');
  assert.equal(ex('sqrt(0.25)'), '1/2');
  assert.equal(ex('sqrt(0)'), '0');
  assert.throws(() => ex('sqrt(2)'), (err) => err instanceof EvaluationError && /sqrt\(2\) is not a rational number/.test(err.message));
  assert.throws(() => ex('sqrt(-1)'), /sqrt\(-1\) is not a real number/);
});

test('exact mode min and max compare fractions exactly', () => {
  assert.equal(ex('max(1/3, 1/4)'), '1/3');
  assert.equal(ex('min(0.5, 1/3, 2/5)'), '1/3');
  assert.equal(ex('max(-1/2)'), '-1/2');
  assert.equal(ex('min(1/3, 2/6)'), '1/3');
});

test('sin and cos are unavailable in exact mode, and argument counts are still checked first', () => {
  assert.throws(() => ex('sin(1)'), (err) => err instanceof EvaluationError && /sin is not available in exact mode/.test(err.message));
  assert.throws(() => ex('cos(0)'), /cos is not available in exact mode/);
  assert.throws(() => ex('sin()'), /sin expects 1 argument but got 0/);
  assert.deepEqual([...BUILTIN_FUNCTIONS], ['sin', 'cos', 'sqrt', 'min', 'max']);
});

test('exact mode accepts numbers, BigInts and Fractions as variables', () => {
  assert.equal(ex('x + y + z', { x: 0.1, y: 3n, z: Fraction.from('1/3') }), '103/30');
  assert.equal(ex('n * n', { n: 12345678901234567890n }), (12345678901234567890n ** 2n).toString());
  for (const bad of ['1/3', NaN, Infinity, null, {}]) {
    assert.throws(() => ex('x', { x: bad }), (err) => err instanceof EvaluationError && /variable 'x' is not a number/.test(err.message));
  }
  assert.throws(() => ex('missing + 1'), /undefined variable 'missing'/);
});

test('user-defined functions work in exact mode', () => {
  const functions = new Map();
  assert.equal(calculate('f(x) = x/3 + 1/3', {}, functions, { exact: true }), undefined);
  assert.equal(ex('f(1)', {}, functions), '2/3');
  assert.equal(calculate('g(a, b) = sqrt(a^2 + b^2)', {}, functions, { exact: true }), undefined);
  assert.equal(ex('g(3/5, 4/5)', {}, functions), '1');
  assert.equal(ex('f(g(3, 4))', {}, functions), '2');
  assert.throws(() => ex('f(1, 2)', {}, functions), /f expects 1 argument but got 2/);
  calculate('loop(x) = loop(x)', {}, functions, { exact: true });
  assert.throws(() => ex('loop(1)', {}, functions), /maximum call depth/);
});

test('exact mode reports division by zero and keeps the other error types', () => {
  assert.throws(() => ex('1 / 0'), (err) => err instanceof EvaluationError && /division by zero/.test(err.message));
  assert.throws(() => ex('1 / (1/2 - 1/2)'), /division by zero/);
  assert.throws(() => ex('1 +'), ParseError);
  assert.throws(() => ex('1 $ 2'), TokenizeError);
  assert.throws(() => ex('foo(1)'), /undefined function 'foo'/);
});

test('float mode is unchanged and exact mode returns Fraction values', () => {
  assert.equal(calculate('0.1 + 0.2'), 0.30000000000000004);
  assert.equal(calculate('0.1 + 0.2', {}, new Map(), { exact: false }), 0.30000000000000004);
  const result = calculate('1/3', {}, new Map(), { exact: true });
  assert.ok(result instanceof Fraction);
  assert.ok(result.equals(F(1, 3)));
  assert.deepEqual(parse('12345678901234567890'), { type: 'num', value: 12345678901234567890 });
  assert.deepEqual(parse('12345678901234567890', { exact: true }), {
    type: 'num',
    value: 12345678901234567890,
    text: '12345678901234567890',
  });
  assert.equal(evaluate(parse('0.1'), {}, new Map(), { exact: true }).toString(), '1/10');
  assert.throws(() => evaluate(parse('1'), {}, new Map(), null), TypeError);
});

// ---------------------------------------------------------------------------
// REPL --exact
// ---------------------------------------------------------------------------

test('repl --exact prints results as fractions', () => {
  const { stdout, stderr, code } = runRepl('1/3 + 1/6\n0.1 + 0.2\n7/2 * 2\n2^100\n', ['--exact']);
  assert.equal(stdout, '1/2\n3/10\n7\n1267650600228229401496703205376\n');
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('repl --exact keeps variables, ans, functions and :vars exact', () => {
  const { stdout } = runRepl('x = 2/3\nx * 3\nans / 4\nf(a) = a^2\nf(x)\n:vars\n', ['--exact']);
  assert.equal(stdout, 'x = 2/3\n2\n1/2\ndefined f(a)\n4/9\nans = 4/9\nx = 2/3\nf(a) = a^2\n');
});

test('repl --exact reports inexact results on stderr and keeps going', () => {
  const { stdout, stderr, code } = runRepl('sqrt(2)\nsin(1)\n2^0.5\n1/0\n1/3\n', ['--exact']);
  assert.equal(stdout, '1/3\n');
  assert.deepEqual(stderr.trim().split('\n'), [
    'error: sqrt(2) is not a rational number',
    'error: sin is not available in exact mode',
    'error: 2 ^ (1/2) is not a rational number',
    'error: division by zero',
  ]);
  assert.equal(code, 0);
});

test('repl without --exact is unchanged, and unknown arguments are rejected', () => {
  assert.equal(runRepl('0.1 + 0.2\n1/3\n').stdout, '0.3\n0.333333333333\n');
  const bad = runRepl('1 + 1\n', ['--nope']);
  assert.equal(bad.code, 2);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /unknown argument '--nope'/);
  assert.match(bad.stderr, /usage: node repl\.mjs \[--exact\]/);
});

test('repl :help describes the current mode', () => {
  const exact = runRepl(':help\n', ['--exact']).stdout;
  assert.ok(exact.includes('Exact mode'));
  assert.ok(exact.includes('sin and cos are unavailable in exact mode'));
  const normal = runRepl(':help\n').stdout;
  assert.ok(normal.includes('--exact'));
  assert.ok(!normal.includes('unavailable'));
});

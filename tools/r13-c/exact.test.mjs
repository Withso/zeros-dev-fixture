import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  Fraction,
  calculate,
  calculateExact,
  createCalculator,
  parse,
  tokenize,
  CalcEvalError,
} from './calc.mjs';

const F = (n, d = 1n) => new Fraction(BigInt(n), BigInt(d));
const exact = (src, vars, functions) => calculateExact(src, vars, functions).toString();

// ------------------------------------------------------------------ Fraction

test('Fraction normalises sign and lowest terms', () => {
  assert.equal(F(2, 4).toString(), '1/2');
  assert.equal(F(3, -6).toString(), '-1/2');
  assert.equal(F(-3, -6).toString(), '1/2');
  assert.equal(F(0, -5).toString(), '0');
  assert.equal(F(10, 5).toString(), '2');
  assert.deepEqual([F(6, 8).num, F(6, 8).den], [3n, 4n]);
});

test('Fraction constructor validates its arguments', () => {
  assert.throws(() => new Fraction(1n, 0n), RangeError);
  assert.throws(() => new Fraction(1, 2), TypeError);
  assert.throws(() => new Fraction('1', 2n), TypeError);
  assert.throws(() => new Fraction(undefined), TypeError);
});

test('Fraction add and sub are exact', () => {
  assert.equal(F(1, 2).add(F(1, 3)).toString(), '5/6');
  assert.equal(F(1, 2).sub(F(1, 3)).toString(), '1/6');
  assert.equal(F(1, 3).add(F(2, 3)).toString(), '1');
  assert.equal(F(1, 10).add(F(2, 10)).toString(), '3/10');
});

test('Fraction mul and div are exact, and dividing by zero throws', () => {
  assert.equal(F(2, 3).mul(F(3, 4)).toString(), '1/2');
  assert.equal(F(2, 3).div(F(4, 9)).toString(), '3/2');
  assert.equal(F(-1, 2).div(F(-1, 4)).toString(), '2');
  assert.throws(() => F(1, 2).div(F(0)), RangeError);
});

test('Fraction pow handles zero, negative and huge exponents', () => {
  assert.equal(F(2, 3).pow(3).toString(), '8/27');
  assert.equal(F(2, 3).pow(-2).toString(), '9/4');
  assert.equal(F(5, 7).pow(0).toString(), '1');
  assert.equal(F(0).pow(3).toString(), '0');
  assert.throws(() => F(0).pow(-1), RangeError);
  assert.equal(F(-1).pow(10n ** 30n + 1n).toString(), '-1');
  assert.equal(F(1).pow(10n ** 30n).toString(), '1');
  assert.throws(() => F(1, 2).pow(1.5), TypeError);
});

test('Fraction cmp and equals compare values, not representations', () => {
  assert.equal(F(1, 2).cmp(F(2, 4)), 0);
  assert.ok(F(1, 2).equals(F(3, 6)));
  assert.equal(F(1, 3).cmp(F(1, 2)), -1);
  assert.equal(F(-1, 3).cmp(F(-1, 2)), 1);
  assert.equal(F(1, 2).cmp('0.5'), 0);
});

test('Fraction.parse reads decimals, exponents and fraction text', () => {
  const cases = {
    '0.75': '3/4',
    '-1.5': '-3/2',
    '+2': '2',
    '1e3': '1000',
    '2.5e-3': '1/400',
    '.5': '1/2',
    '5.': '5',
    '3/4': '3/4',
    ' 6 / 8 ': '3/4',
    '1.5/3': '1/2',
    '-6/-8': '3/4',
  };
  for (const [text, expected] of Object.entries(cases)) {
    assert.equal(Fraction.parse(text).toString(), expected, text);
  }
});

test('Fraction.parse rejects malformed text', () => {
  for (const bad of ['', 'abc', '1/2/3', '1/', '/2', '1.2.3', '1e', '--1']) {
    assert.throws(() => Fraction.parse(bad), SyntaxError, JSON.stringify(bad));
  }
  assert.throws(() => Fraction.parse('1/0'), RangeError);
  assert.throws(() => Fraction.parse('1e99999'), RangeError);
  assert.throws(() => Fraction.parse(5), TypeError);
});

test('Fraction.from converts numbers via their decimal form', () => {
  assert.equal(Fraction.from(0.1).toString(), '1/10');
  assert.equal(Fraction.from(0.75).toString(), '3/4');
  assert.equal(Fraction.from(5).toString(), '5');
  assert.equal(Fraction.from(-2.5).toString(), '-5/2');
  assert.equal(Fraction.from(10n).toString(), '10');
  assert.equal(Fraction.from(1e21).toString(), '1000000000000000000000');
  assert.equal(Fraction.from('3/4').toString(), '3/4');
  const f = F(1, 3);
  assert.equal(Fraction.from(f), f);
  assert.throws(() => Fraction.from(NaN), RangeError);
  assert.throws(() => Fraction.from(Infinity), RangeError);
  assert.throws(() => Fraction.from({}), TypeError);
  assert.throws(() => Fraction.from(null), TypeError);
});

test('Fraction output, conversion and immutability', () => {
  assert.equal(F(3, 4).toString(), '3/4');
  assert.equal(JSON.stringify({ x: F(-3, 4) }), '{"x":"-3/4"}');
  assert.equal(F(7, 2).toNumber(), 3.5);
  assert.ok(Math.abs(F(1, 3).toNumber() - 1 / 3) < 1e-16);
  assert.ok(Math.abs(new Fraction(10n ** 400n, 10n ** 399n).toNumber() - 10) < 1e-9);
  assert.deepEqual([F(4, 2).isInteger, F(1, 2).isInteger], [true, false]);
  assert.deepEqual([F(-1, 2).sign, F(0).sign, F(1, 2).sign], [-1, 0, 1]);
  assert.ok(Object.isFrozen(F(1, 2)));
  assert.throws(() => {
    F(1, 2).num = 5n;
  }, TypeError);
});

// ---------------------------------------------------------- exact evaluation

test('exact mode removes floating-point error', () => {
  assert.equal(exact('0.1 + 0.2'), '3/10');
  assert.ok(calculateExact('0.1 + 0.2').equals(F(3, 10)));
  assert.equal(exact('1/3 * 3'), '1');
  assert.equal(exact('1/3 + 1/6'), '1/2');
  assert.equal(exact('0.1 * 3 - 0.3'), '0');
});

test('exact mode keeps the usual precedence and associativity', () => {
  assert.equal(exact('1/2 + 1/3 * 3/4'), '3/4');
  assert.equal(exact('8/4/2'), '1');
  assert.equal(exact('10 - 4 - 3'), '3');
  assert.equal(exact('2^3^2'), '512');
  assert.equal(exact('-2^2'), '-4');
  assert.equal(exact('(1 + 2) / (3 - 6)'), '-1');
  assert.equal(exact('-(-1/2)'), '1/2');
});

test('exact mode reads number literals exactly, including very long ones', () => {
  assert.equal(exact('1.5e2 + .5'), '301/2');
  assert.equal(exact('1e-3'), '1/1000');
  const long = calculateExact('0.1234567890123456789012345');
  assert.ok(long.equals(new Fraction(1234567890123456789012345n, 10n ** 25n)));
});

test('exact mode supports integer powers, including negative ones', () => {
  assert.equal(exact('2^-3'), '1/8');
  assert.equal(exact('(2/3)^-2'), '9/4');
  assert.equal(exact('(1/2)^4'), '1/16');
  assert.equal(exact('0^0'), '1');
  assert.equal(exact('(-2)^3'), '-8');
});

test('exact mode rejects fractional exponents and zero to a negative power', () => {
  assert.throws(() => calculateExact('2^(1/2)'), (e) => {
    assert.ok(e instanceof CalcEvalError);
    assert.match(e.message, /Exponent 1\/2 is not an integer/);
    return true;
  });
  assert.throws(() => calculateExact('4^0.5'), CalcEvalError);
  assert.throws(() => calculateExact('0^-1'), /Division by zero/);
});

test('exact mode reports division by zero as CalcEvalError', () => {
  assert.throws(() => calculateExact('1/0'), CalcEvalError);
  assert.throws(() => calculateExact('1/(1/2 - 0.5)'), /Division by zero/);
});

test('exact sqrt works only for perfect rational squares', () => {
  assert.equal(exact('sqrt(49/16)'), '7/4');
  assert.equal(exact('sqrt(0.25)'), '1/2');
  assert.equal(exact('sqrt(0)'), '0');
  assert.equal(exact('sqrt(10^40)'), '100000000000000000000');
  assert.throws(() => calculateExact('sqrt(2)'), /sqrt\(2\) is not a rational number/);
  assert.throws(() => calculateExact('sqrt(2/9)'), CalcEvalError);
  assert.throws(() => calculateExact('sqrt(-4)'), /negative/);
});

test('exact sin and cos are defined only at zero', () => {
  assert.equal(exact('sin(0)'), '0');
  assert.equal(exact('cos(0)'), '1');
  assert.equal(exact('cos(1 - 1)'), '1');
  assert.throws(() => calculateExact('sin(1)'), /sin\(1\) has no exact rational value/);
  assert.throws(() => calculateExact('cos(1/2)'), CalcEvalError);
});

test('exact min and max compare exactly', () => {
  assert.equal(exact('max(1/3, 0.3, 1/4)'), '1/3');
  assert.equal(exact('min(1/3, 0.3, 1/4)'), '1/4');
  assert.equal(exact('max(-1/2)'), '-1/2');
  assert.equal(exact('min(2/4, 1/2)'), '1/2');
  assert.throws(() => calculateExact('max()'), /expects at least 1 argument/);
});

test('exact variables accept Fractions, BigInts, numbers and fraction strings', () => {
  const vars = { a: F(1, 3), b: 2n, c: 0.5, d: '3/4' };
  assert.equal(exact('a * 3', vars), '1');
  assert.equal(exact('b ^ 100', vars), (2n ** 100n).toString());
  assert.equal(exact('c + c', vars), '1');
  assert.equal(exact('d * 4', vars), '3');
  for (const bad of ['abc', NaN, Infinity, null, undefined, {}, true]) {
    assert.throws(() => calculateExact('x', { x: bad }), /not a rational number/, String(bad));
  }
  assert.throws(() => calculateExact('y'), /Undefined variable "y"/);
});

test('exact mode runs user functions and shares them with the float evaluator', () => {
  const calc = createCalculator({}, { exact: true });
  assert.equal(calc.exact, true);
  assert.equal(calc.run('third(x) = x / 3'), undefined);
  assert.equal(calc.run('third(1)').toString(), '1/3');
  assert.equal(calc.run('third(1) + third(2)').toString(), '1');
  assert.equal(calc.run('hyp(a, b) = sqrt(a^2 + b^2)'), undefined);
  assert.equal(calc.run('hyp(3/5, 4/5)').toString(), '1');

  const functions = new Map();
  calculate('twice(x) = x * 2', {}, functions);
  assert.equal(exact('twice(1/3)', {}, functions), '2/3');
  assert.equal(calculate('twice(1.5)', {}, functions), 3);
  assert.equal(createCalculator().exact, false);
});

test('exact mode computes huge values without losing a digit', () => {
  assert.equal(exact('2^200'), (2n ** 200n).toString());
  assert.equal(exact('(1/3)^50'), `1/${3n ** 50n}`);
  assert.equal(exact('3^100 - 3^100 + 1/7'), '1/7');
  assert.equal(exact('10^30 + 1/10^30 - 10^30'), `1/${10n ** 30n}`);
  assert.equal(exact('1^(10^30)'), '1');
  assert.equal(exact('(-1)^(10^30 + 1)'), '-1');
});

test('exact mode refuses results that would not fit in memory', () => {
  assert.throws(() => calculateExact('2^100000000'), /too large/);
  assert.throws(() => calculateExact('7^(10^30)'), /too large/);
  assert.throws(() => calculateExact('(1/2)^1000000'), /too large/);
  assert.equal(calculateExact('2^60000').num, 2n ** 60000n);
  assert.throws(() => calculateExact('2^60000 * 2^60000'), /too large/);
});

test('float evaluation is unchanged and raw literal text is opt-in', () => {
  assert.notEqual(calculate('0.1 + 0.2'), 0.3);
  assert.equal(calculate('2^3^2'), 512);
  assert.deepEqual(parse('1.50'), { type: 'num', value: 1.5 });
  assert.deepEqual(parse('1.50', { raw: true }), { type: 'num', value: 1.5, raw: '1.50' });
  assert.equal(tokenize('1.50')[0].raw, '1.50');
  assert.equal(tokenize('x')[0].raw, undefined);
});

// ---------------------------------------------------------------- REPL --exact

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (args, ...lines) => {
  const r = spawnSync(process.execPath, [REPL, ...args], {
    input: lines.length ? `${lines.join('\n')}\n` : '',
    encoding: 'utf8',
    timeout: 10_000,
  });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL --exact prints fractions, rejects unknown options, and plain mode is unchanged', () => {
  const lines = ['0.1 + 0.2', '1/3 + 1/6', 'x = 2/3', 'x * 3', '2^0.5', 'f(t) = t / 3', 'f(1)', ':vars'];
  const { code, out, err } = runRepl(['--exact'], ...lines);
  assert.equal(code, 0);
  assert.deepEqual(out, ['3/10', '1/2', 'x = 2/3', '2', 'defined f(t)', '1/3', 'ans = 1/3', 'x = 2/3']);
  assert.equal(err.length, 1);
  assert.match(err[0], /Exponent 1\/2 is not an integer/);

  assert.deepEqual(runRepl([], '0.1 + 0.2', '1/3').out, ['0.3', '0.333333333333333']);

  const bad = runRepl(['--bogus'], '1+1');
  assert.equal(bad.code, 1);
  assert.deepEqual(bad.out, []);
  assert.match(bad.err[0], /unknown option "--bogus"/);
});

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  Calculator,
  EvaluationError,
  Fraction,
  MAX_EXACT_BITS,
  calculate,
  evaluate,
  parse,
} from './calc.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));

const frac = (n, d = 1n) => new Fraction(BigInt(n), BigInt(d));
const exact = (source, vars = {}, functions = new Map()) => calculate(source, vars, functions, { exact: true });
const exactString = (source, vars) => String(exact(source, vars));

describe('Fraction', () => {
  test('normalises to lowest terms with a positive denominator', () => {
    const half = new Fraction(2n, 4n);
    assert.equal(half.numerator, 1n);
    assert.equal(half.denominator, 2n);
    const negative = new Fraction(1n, -2n);
    assert.equal(negative.numerator, -1n);
    assert.equal(negative.denominator, 2n);
    const zero = new Fraction(0n, -7n);
    assert.equal(zero.numerator, 0n);
    assert.equal(zero.denominator, 1n);
    assert.equal(String(new Fraction(6n)), '6');
    assert.equal(String(new Fraction(-6n, -3n)), '2');
    assert.deepEqual(new Fraction(2n, 4n), new Fraction(-3n, -6n));
  });

  test('the constructor rejects a zero denominator and non-BigInt arguments', () => {
    assert.throws(() => new Fraction(1n, 0n), RangeError);
    assert.throws(() => new Fraction(1, 2), TypeError);
    assert.throws(() => new Fraction('1'), TypeError);
    assert.throws(() => new Fraction(1.5), TypeError);
    assert.throws(() => new Fraction(1n, 2), TypeError);
  });

  test('Fraction.from converts BigInts, numbers (as the decimal they print as), strings and Fractions', () => {
    assert.equal(String(Fraction.from(5n)), '5');
    assert.equal(String(Fraction.from(7)), '7');
    assert.equal(String(Fraction.from(0.1)), '1/10');
    assert.equal(String(Fraction.from(-2.5)), '-5/2');
    assert.equal(String(Fraction.from(1e21)), '1000000000000000000000');
    assert.equal(String(Fraction.from('3/6')), '1/2');
    const third = frac(1, 3);
    assert.equal(Fraction.from(third), third);
    assert.throws(() => Fraction.from(NaN), RangeError);
    assert.throws(() => Fraction.from(Infinity), RangeError);
    for (const bad of [null, undefined, {}, true, []]) {
      assert.throws(() => Fraction.from(bad), TypeError);
    }
  });

  test('Fraction.parse reads rationals and decimals', () => {
    const cases = [
      ['3/4', '3/4'], ['-6/8', '-3/4'], ['6/-8', '-3/4'], [' 3 / 4 ', '3/4'], ['10/5', '2'],
      ['0.75', '3/4'], ['.5', '1/2'], ['5.', '5'], ['-0.25', '-1/4'], ['+3', '3'], ['0', '0'],
      ['1.5e-3', '3/2000'], ['2e3', '2000'], ['1e-2', '1/100'], [' 7 ', '7'],
    ];
    for (const [text, expected] of cases) {
      assert.equal(String(Fraction.parse(text)), expected, text);
    }
  });

  test('Fraction.parse rejects bad input', () => {
    for (const bad of ['', ' ', 'abc', '1/2/3', '1.2.3', '1e', '.', '--1', '1/', '/2', '1 2', 'e5']) {
      assert.throws(() => Fraction.parse(bad), SyntaxError, JSON.stringify(bad));
    }
    assert.throws(() => Fraction.parse('1/0'), RangeError);
    assert.throws(() => Fraction.parse('1e99999'), RangeError);
    assert.throws(() => Fraction.parse(5), TypeError);
    assert.throws(() => Fraction.parse(null), TypeError);
  });

  test('add, sub, mul, div, neg, abs and reciprocal are exact', () => {
    const half = frac(1, 2);
    const third = frac(1, 3);
    assert.equal(String(half.add(third)), '5/6');
    assert.equal(String(half.sub(third)), '1/6');
    assert.equal(String(half.sub(half)), '0');
    assert.equal(String(frac(2, 3).mul(frac(3, 4))), '1/2');
    assert.equal(String(half.div(frac(1, 4))), '2');
    assert.equal(String(frac(-1, 2).mul(frac(-1, 2))), '1/4');
    assert.equal(String(third.add(0.5)), '5/6'); // numbers and BigInts are accepted
    assert.equal(String(third.mul(3n)), '1');
    assert.equal(String(frac(-2, 3).reciprocal()), '-3/2');
    assert.equal(String(frac(-2, 3).abs()), '2/3');
    assert.equal(String(frac(-2, 3).neg()), '2/3');
    assert.throws(() => half.div(0), RangeError);
    assert.throws(() => frac(0).reciprocal(), RangeError);
  });

  test('pow takes integer exponents, including negative, zero and astronomically large ones for 0, 1 and -1', () => {
    assert.equal(String(frac(2, 3).pow(3)), '8/27');
    assert.equal(String(frac(2, 3).pow(-2)), '9/4');
    assert.equal(String(frac(5, 7).pow(0)), '1');
    assert.equal(String(frac(-2).pow(3)), '-8');
    assert.equal(String(frac(-2).pow(2n)), '4');
    assert.equal(String(frac(2).pow(frac(100))), '1267650600228229401496703205376');
    assert.equal(String(frac(0).pow(0)), '1');
    assert.equal(String(frac(0).pow(5)), '0');
    assert.equal(String(frac(-1).pow(10n ** 30n)), '1');
    assert.equal(String(frac(-1).pow(10n ** 30n + 1n)), '-1');
    assert.equal(String(frac(1).pow(-(10n ** 30n))), '1');
    assert.throws(() => frac(0).pow(-1), RangeError);
    assert.throws(() => frac(1, 2).pow(0.5), RangeError);
    assert.throws(() => frac(2).pow(frac(1, 2)), RangeError);
  });

  test('compare, equals, sign, isInteger, isZero and sqrt', () => {
    assert.equal(frac(1, 3).compare(frac(1, 2)), -1);
    assert.equal(frac(1, 2).compare(frac(1, 3)), 1);
    assert.equal(frac(-1, 3).compare(frac(-1, 2)), 1);
    assert.equal(frac(2, 4).compare(frac(1, 2)), 0);
    assert.ok(frac(2, 4).equals(0.5));
    assert.ok(!frac(1, 3).equals(0.3));
    const sorted = [frac(3, 4), frac(-1, 2), frac(1, 3), frac(0)].sort((a, b) => a.compare(b));
    assert.deepEqual(sorted.map(String), ['-1/2', '0', '1/3', '3/4']);
    assert.deepEqual([frac(-5, 2), frac(0), frac(1, 9)].map((f) => f.sign()), [-1, 0, 1]);
    assert.ok(frac(6, 3).isInteger() && !frac(1, 3).isInteger());
    assert.ok(frac(0, 5).isZero() && !frac(1, 5).isZero());
    assert.equal(String(frac(9, 4).sqrt()), '3/2');
    assert.equal(String(frac(0).sqrt()), '0');
    assert.throws(() => frac(2).sqrt(), RangeError);
    assert.throws(() => frac(1, 2).sqrt(), RangeError);
    assert.throws(() => frac(-4).sqrt(), RangeError);
  });

  test('toString and toNumber, including values beyond the double range', () => {
    assert.equal(`${frac(3, 4)}`, '3/4');
    assert.equal(String(frac(-5)), '-5');
    assert.equal(String(frac(0)), '0');
    assert.equal(frac(3, 4).toNumber(), 0.75);
    assert.equal(frac(-7, 2).toNumber(), -3.5);
    assert.equal(frac(0).toNumber(), 0);
    assert.ok(Math.abs(frac(1, 3).toNumber() - 1 / 3) < 1e-16);
    assert.equal(new Fraction(10n ** 400n, 10n ** 399n).toNumber(), 10);
    assert.equal(new Fraction(10n ** 400n).toNumber(), Infinity);
    assert.equal(new Fraction(1n, 10n ** 400n).toNumber(), 0);
    assert.ok(Math.abs(new Fraction(1n, 10n ** 300n).toNumber() / 1e-300 - 1) < 1e-12);
  });

  test('Fractions are frozen and operations return new instances', () => {
    const a = frac(1, 2);
    assert.ok(Object.isFrozen(a));
    assert.throws(() => { a.numerator = 5n; }, TypeError);
    const b = a.add(frac(1, 3));
    assert.notEqual(b, a);
    assert.equal(String(a), '1/2');
  });
});

describe('exact evaluation', () => {
  test('0.1 + 0.2 is exactly 3/10 (while floating point is not 0.3)', () => {
    assert.equal(exactString('0.1 + 0.2'), '3/10');
    assert.equal(exactString('0.1 * 3 - 0.3'), '0');
    assert.notEqual(calculate('0.1 + 0.2'), 0.3);
    assert.ok(exact('0.1 + 0.2') instanceof Fraction);
  });

  test('fractions stay exact: 1/3 * 3 is 1', () => {
    const cases = {
      '1/3 + 1/6': '1/2',
      '1/3 * 3': '1',
      '1/3 + 1/3 + 1/3 - 1': '0',
      '10/4': '5/2',
      '-3/6': '-1/2',
      '7/7': '1',
      '2/3 * 3/2': '1',
    };
    for (const [source, expected] of Object.entries(cases)) {
      assert.equal(exactString(source), expected, source);
    }
  });

  test('precedence and associativity are the same as in floating point', () => {
    const cases = {
      '2^3^2': '512',
      '-2^2': '-4',
      '(-2)^2': '4',
      '10-3-2': '5',
      '64/8/2': '4',
      '8/2*4': '16',
      '1/2/2': '1/4',
      '2^-1': '1/2',
      '2^-2^2': '1/16',
      '1+2*3^2-4/2': '17',
    };
    for (const [source, expected] of Object.entries(cases)) {
      assert.equal(exactString(source), expected, source);
      assert.equal(Fraction.parse(expected).toNumber(), calculate(source), `${source} (float mode agrees)`);
    }
  });

  test('number literals are read exactly from their text, beyond double precision', () => {
    assert.equal(exactString('0.1234567890123456789'), '1234567890123456789/10000000000000000000');
    assert.equal(exactString('1e-30'), '1/1000000000000000000000000000000');
    assert.equal(exactString('1.5e3'), '1500');
    assert.equal(exactString('.5 + 5.'), '11/2');
    assert.equal(exactString('2.5E-2'), '1/40');
    assert.equal(exactString('0.50'), '1/2');
  });

  test('integer exponents work (including negative ones); other exponents are errors', () => {
    assert.equal(exactString('2^-2'), '1/4');
    assert.equal(exactString('(2/3)^3'), '8/27');
    assert.equal(exactString('(2/3)^-2'), '9/4');
    assert.equal(exactString('(-1/2)^3'), '-1/8');
    assert.equal(exactString('2^100'), '1267650600228229401496703205376');
    assert.equal(exactString('2^(4/2)'), '4');
    assert.throws(() => exact('2^0.5'), EvaluationError);
    assert.throws(() => exact('2^(1/2)'), /integer/);
    assert.throws(() => exact('4^(1/2)'), EvaluationError);
  });

  test('division by zero and 0^-1 are errors; 0^0 is 1', () => {
    for (const source of ['1/0', '0/0', '1/(1-1)', '1/0.0', '5/(0.1-0.1)', '0^-1', '0^(0-1)']) {
      assert.throws(() => exact(source), EvaluationError, source);
    }
    assert.equal(exactString('0^0'), '1');
    assert.equal(exactString('0^5'), '0');
  });

  test('sqrt is exact for perfect squares of rationals and an error otherwise', () => {
    assert.equal(exactString('sqrt(16)'), '4');
    assert.equal(exactString('sqrt(9/4)'), '3/2');
    assert.equal(exactString('sqrt(0.25)'), '1/2');
    assert.equal(exactString('sqrt(0)'), '0');
    assert.equal(exactString('sqrt(1e-4)'), '1/100');
    assert.equal(exactString('sqrt(10^40)'), '100000000000000000000');
    for (const source of ['sqrt(2)', 'sqrt(1/2)', 'sqrt(-4)', 'sqrt(1, 2)', 'sqrt()']) {
      assert.throws(() => exact(source), EvaluationError, source);
    }
  });

  test('sin and cos are unavailable; min and max compare exactly', () => {
    assert.throws(() => exact('sin(0)'), /exact mode/);
    assert.throws(() => exact('cos(0)'), /exact mode/);
    assert.equal(exactString('max(1/3, 0.3)'), '1/3');
    assert.equal(exactString('min(1/2, 1/3, 1/4)'), '1/4');
    assert.equal(exactString('max(-1/2, -1/3)'), '-1/3');
    assert.equal(exactString('min(0.1 + 0.2, 0.3)'), '3/10');
    assert.equal(exactString('max(1/3)'), '1/3');
    assert.throws(() => exact('min()'), EvaluationError);
  });

  test('variables may be Fractions, BigInts or finite numbers', () => {
    const vars = { x: frac(1, 3), n: 6n, d: 0.1 };
    assert.equal(exactString('x * 3', vars), '1');
    assert.equal(exactString('n / 4', vars), '3/2');
    assert.equal(exactString('d + d + d', vars), '3/10');
    for (const bad of ['1/2', NaN, Infinity, null, undefined, {}, true]) {
      assert.throws(() => exact('x', { x: bad }), EvaluationError, String(bad));
    }
    assert.throws(() => exact('y', vars), EvaluationError);
    // Floating-point mode does not accept Fractions as variables.
    assert.throws(() => calculate('x', { x: frac(1, 2) }), EvaluationError);
  });

  test('results beyond MAX_EXACT_BITS are errors, and runaway powers are refused quickly', () => {
    assert.equal(MAX_EXACT_BITS, 50_000);
    assert.throws(() => exact('2^100000'), /too large/);
    assert.throws(() => exact('9^9^9'), /too large/);
    assert.throws(() => exact('(10^10000)^3'), /too large/);
    assert.throws(() => exact('2^30000 * 2^30000'), /too large/);
    assert.throws(() => exact('2^(0-100000)'), /too large/);
    assert.equal(exactString('2^10000').length, 3011);
    assert.equal(exactString('2^-10000'), `1/${2n ** 10000n}`);
    assert.equal(exactString('1^1000000000000'), '1');
    assert.equal(exactString('(-1)^1000000000001'), '-1');
    assert.equal(exactString('0^1000000000000'), '0');
  });
});

describe('Calculator and API in exact mode', () => {
  test('user functions, variables and literals inside bodies are exact', () => {
    const calc = new Calculator({}, { exact: true });
    assert.equal(calc.exact, true);
    assert.equal(calc.run('third(x) = x / 3'), undefined);
    assert.equal(String(calc.run('third(1) + third(2)')), '1');
    calc.run('g(x) = x + 0.1');
    assert.equal(String(calc.run('g(0.2)')), '3/10');
    calc.run('hyp(a, b) = sqrt(a^2 + b^2)');
    assert.equal(String(calc.run('hyp(3/5, 4/5)')), '1');
    calc.vars.k = frac(1, 7);
    assert.equal(String(calc.run('k * 7')), '1');
    assert.ok(calc.run('1/2') instanceof Fraction);
    calc.run('loop(x) = loop(x)');
    assert.throws(() => calc.run('loop(1)'), EvaluationError);
    assert.throws(() => calc.run('sin(x) = x'), EvaluationError);
  });

  test('floating point stays the default and the exact option is explicit', () => {
    assert.equal(typeof calculate('0.1 + 0.2'), 'number');
    assert.equal(new Calculator().exact, false);
    assert.equal(new Calculator().run('1/2'), 0.5);
    assert.ok(calculate('1/3', {}, new Map(), { exact: true }) instanceof Fraction);
    // ASTs without literal text (default parse) still evaluate exactly.
    assert.equal(String(evaluate(parse('0.1 + 0.2'), {}, new Map(), { exact: true })), '3/10');
    // `{ exact: true }` makes the parser keep each literal's text; the default does not.
    assert.deepEqual(parse('0.50', { exact: true }), { type: 'num', value: 0.5, text: '0.50' });
    assert.deepEqual(parse('0.50'), { type: 'num', value: 0.5 });
    assert.throws(() => evaluate(parse('1'), {}, new Map(), null), TypeError);
  });
});

describe('repl --exact (child process)', () => {
  function run(args, ...lines) {
    const result = spawnSync(process.execPath, [REPL, ...args], {
      input: lines.map((l) => `${l}\n`).join(''),
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.error, undefined);
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  test('--exact prints fractions with a decimal approximation; the default prints floats', () => {
    const inputs = ['0.1 + 0.2', '1/3', '6/3', '-1/3 + 1/3', '2/3 * 3/2', '2^100', '-1/3'];
    const exactRun = run(['--exact'], ...inputs);
    assert.equal(
      exactRun.stdout,
      '3/10 ≈ 0.3\n1/3 ≈ 0.333333333333\n2\n0\n1\n1267650600228229401496703205376\n-1/3 ≈ -0.333333333333\n',
    );
    assert.equal(exactRun.stderr, '');
    assert.equal(exactRun.code, 0);
    const floatRun = run([], '0.1 + 0.2', '1/3', '6/3');
    assert.equal(floatRun.stdout, '0.3\n0.333333333333\n2\n');
  });

  test('--exact sessions keep variables, ans and functions exact and report errors on stderr', () => {
    const r = run(
      ['--exact'],
      'x = 1/3', 'x * 3', ':vars', 'f(t) = t / 7', 'f(1) + f(6)', ':funcs',
      '2 ^ 0.5', 'sin(1)', '1/0', 'sqrt(2)', '1/4 + 1/4',
    );
    assert.equal(
      r.stdout,
      [
        'x = 1/3 ≈ 0.333333333333',
        '1',
        'ans = 1',
        'x = 1/3 ≈ 0.333333333333',
        'defined f(t)',
        '1',
        'f(t) = t / 7',
        '1/2 ≈ 0.5',
        '',
      ].join('\n'),
    );
    const errors = r.stderr.trim().split('\n');
    assert.equal(errors.length, 4);
    assert.match(errors[0], /not an integer/);
    assert.match(errors[1], /sin\(\) is not available in exact mode/);
    assert.match(errors[2], /Division by zero/);
    assert.match(errors[3], /sqrt\(2\) is not a rational number/);
    assert.equal(r.code, 0);
  });

  test('--help prints usage; an unknown option is an error that exits with code 2 without reading input', () => {
    const help = run(['--help'], '1 + 1');
    assert.equal(help.code, 0);
    assert.match(help.stdout, /--exact/);
    assert.equal(help.stderr, '');
    assert.ok(!help.stdout.includes('2\n'), 'input is not evaluated after --help');
    assert.equal(run(['-h']).stdout, help.stdout);
    const bad = run(['--bogus'], '1 + 1');
    assert.equal(bad.code, 2);
    assert.equal(bad.stdout, '');
    assert.match(bad.stderr, /Unknown option '--bogus'/);
    assert.match(bad.stderr, /Usage:/);
    assert.equal(run(['--exact', '--nope']).code, 2);
  });
});

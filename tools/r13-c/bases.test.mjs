import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { toBase, fromBase, expansion, parseInteger, baseOf, bits, Fraction } from './calc.mjs';

const frac = (text, base) => fromBase(text, base).toString();

// -------------------------------------------------------------------- bases

test('baseOf accepts numbers, numeric text and names', () => {
  assert.equal(baseOf(2), 2);
  assert.equal(baseOf('16'), 16);
  assert.equal(baseOf('hex'), 16);
  assert.equal(baseOf('BIN'), 2);
  assert.equal(baseOf('octal'), 8);
  assert.equal(baseOf('dec'), 10);
  for (const bad of [1, 37, 2.5, 'x', '', null, '1e1']) assert.throws(() => baseOf(bad), /base must be an integer from 2 to 36/, String(bad));
});

test('toBase converts integers between bases', () => {
  assert.equal(toBase(255, 16), 'ff');
  assert.equal(toBase(255, 2), '11111111');
  assert.equal(toBase(255, 8), '377');
  assert.equal(toBase(35, 36), 'z');
  assert.equal(toBase(-255, 16), '-ff');
  assert.equal(toBase(0, 2), '0');
  assert.equal(toBase('1000', 'hex'), '3e8');
  assert.equal(toBase(10n ** 30n, 36), '2oy99wnkl1c76diocq9s'); // cross-checked with Python
  assert.equal(fromBase(toBase(10n ** 30n, 36), 36).toString(), (10n ** 30n).toString());
  assert.equal(toBase(255), '255'); // base 10 by default
});

test('toBase reads prefixed text and fractions', () => {
  assert.equal(toBase('0xff', 2), '11111111');
  assert.equal(toBase('0b101', 10), '5');
  assert.equal(toBase('-0o17', 10), '-15');
  assert.equal(toBase('0.5', 2), '0.1');
  assert.equal(toBase(0.25, 2), '0.01');
  assert.equal(toBase(new Fraction(7n, 4n), 2), '1.11');
  assert.equal(toBase('-7/4', 2), '-1.11');
});

test('repeating expansions put the period in parentheses', () => {
  assert.equal(toBase('1/3', 10), '0.(3)');
  assert.equal(toBase('1/6', 10), '0.1(6)');
  assert.equal(toBase('1/7', 10), '0.(142857)');
  assert.equal(toBase('-22/7', 10), '-3.(142857)');
  assert.equal(toBase('1/3', 3), '0.1');
  assert.equal(toBase('1/10', 2), '0.0(0011)');
  assert.equal(toBase('1/3', 2), '0.(01)');
  assert.equal(toBase('1/12', 6), '0.03'); // 1/12 = 0*1/6 + 3/36
});

test('expansion returns the digit groups', () => {
  assert.deepEqual(expansion('1/6', 10), { negative: false, integer: '0', fixed: '1', repeating: '6' });
  assert.deepEqual(expansion('-5/4', 10), { negative: true, integer: '1', fixed: '25', repeating: '' });
  assert.deepEqual(expansion(7, 2), { negative: false, integer: '111', fixed: '', repeating: '' });
  assert.deepEqual(expansion('1/7', 10).repeating, '142857');
});

test('a very long period is refused', () => {
  assert.throws(() => toBase('1/100003', 10), /Expansion is longer than 10000 digits/);
  assert.equal(expansion('1/17', 10).repeating.length, 16); // full-reptend primes
  assert.equal(expansion('1/97', 10).repeating.length, 96);
  assert.equal(expansion('1/9973', 10).repeating.length, 554); // long, but under the limit
});

test('toBase validates its input', () => {
  assert.throws(() => toBase(10, 1), RangeError);
  assert.throws(() => toBase('abc', 10), SyntaxError);
  assert.throws(() => toBase(NaN, 10), RangeError);
  assert.throws(() => toBase({}, 10), TypeError);
});

// ---------------------------------------------------------------- fromBase

test('fromBase reads integers and fractions', () => {
  assert.equal(frac('ff', 16), '255');
  assert.equal(frac('FF', 16), '255');
  assert.equal(frac('-1010', 2), '-10');
  assert.equal(frac('+7', 8), '7');
  assert.equal(frac('0.1', 2), '1/2');
  assert.equal(frac('.5', 10), '1/2');
  assert.equal(frac('1.', 10), '1');
  assert.equal(frac('z', 36), '35');
});

test('fromBase understands repeating digits', () => {
  assert.equal(frac('0.(3)', 10), '1/3');
  assert.equal(frac('0.1(6)', 10), '1/6');
  assert.equal(frac('0.(9)', 10), '1');
  assert.equal(frac('3.(142857)', 10), '22/7');
  assert.equal(frac('-0.0(0011)', 2), '-1/10');
  assert.equal(frac('0.(1)', 2), '1');
  assert.equal(frac('0.(a)', 16), '2/3');
});

test('fromBase rejects malformed text', () => {
  for (const bad of ['', '.', 'g', '1.(', '1.2(3)4', '0.()', '1..2', '--1', '1 2', '(3)']) {
    assert.throws(() => fromBase(bad, 10), SyntaxError, `should reject "${bad}"`);
  }
  assert.throws(() => fromBase('2', 2), { name: 'SyntaxError', message: 'Invalid digit "2" for base 2 in "2"' });
  assert.throws(() => fromBase('1', 99), RangeError);
  assert.throws(() => fromBase(5, 10), TypeError);
  assert.throws(() => fromBase('1'.repeat(10001), 10), /more than 10000 digits/);
});

test('fromBase inverts toBase for many fractions and bases', () => {
  const values = ['0', '1', '-1', '1/2', '1/3', '-5/6', '22/7', '355/113', '1/97', '123456789/1000', '-1/1024'];
  for (const base of [2, 3, 7, 10, 16, 36]) {
    for (const v of values) {
      assert.equal(frac(toBase(v, base), base), Fraction.from(v).toString(), `${v} in base ${base}`);
    }
  }
});

// ---------------------------------------------------------------- parseInteger

test('parseInteger reads decimal, prefixed text, numbers and BigInts', () => {
  assert.equal(parseInteger('42'), 42n);
  assert.equal(parseInteger(' -42 '), -42n);
  assert.equal(parseInteger('0b1010'), 10n);
  assert.equal(parseInteger('0xFF'), 255n);
  assert.equal(parseInteger('-0o17'), -15n);
  assert.equal(parseInteger(7), 7n);
  assert.equal(parseInteger(9n), 9n);
  assert.equal(parseInteger('007'), 7n);
});

test('parseInteger rejects non-integers', () => {
  assert.throws(() => parseInteger('1.5'), SyntaxError);
  assert.throws(() => parseInteger('0b102'), /Invalid digit "2" for base 2/);
  assert.throws(() => parseInteger('0xg'), SyntaxError);
  assert.throws(() => parseInteger(''), SyntaxError);
  assert.throws(() => parseInteger(1.5), RangeError);
  assert.throws(() => parseInteger(2 ** 60), RangeError);
  assert.throws(() => parseInteger(null), TypeError);
});

// -------------------------------------------------------------------- bits

test('and, or, xor and not follow two\'s complement', () => {
  assert.equal(bits.and(12, 10), 8n);
  assert.equal(bits.or(12, 10), 14n);
  assert.equal(bits.xor(12, 10), 6n);
  assert.equal(bits.not(5), -6n);
  assert.equal(bits.and(-1, 255), 255n);
  assert.equal(bits.xor('0xff', '0b1010'), 245n);
  assert.equal(bits.and(2n ** 100n + 5n, 2n ** 100n + 3n), 2n ** 100n + 1n);
});

test('shifts are exact and bounded', () => {
  assert.equal(bits.shl(1, 10), 1024n);
  assert.equal(bits.shl(1, 100), 2n ** 100n);
  assert.equal(bits.shr(1024, 3), 128n);
  assert.equal(bits.shr(-5, 1), -3n); // rounds towards minus infinity
  assert.equal(bits.shr(5, 100), 0n);
  assert.throws(() => bits.shl(1, -1), /shift must be between 0 and 100000/);
  assert.throws(() => bits.shl(1, 100001), RangeError);
});

test('popcount counts one bits', () => {
  assert.equal(bits.popcount(0), 0);
  assert.equal(bits.popcount(255), 8);
  assert.equal(bits.popcount('0b1011'), 3);
  assert.equal(bits.popcount(2n ** 200n - 1n), 200);
  assert.throws(() => bits.popcount(-1), /non-negative/);
});

test('twos and untwos convert signed integers to bit strings and back', () => {
  assert.equal(bits.twos(-5, 8), '11111011');
  assert.equal(bits.twos(5, 8), '00000101');
  assert.equal(bits.twos(-128, 8), '10000000');
  assert.equal(bits.twos(127, 8), '01111111');
  assert.equal(bits.twos(0, 1), '0');
  assert.equal(bits.twos(-1, 1), '1');
  assert.equal(bits.untwos('11111011'), -5n);
  assert.equal(bits.untwos('0101'), 5n);
  assert.equal(bits.untwos('1'), -1n);
  for (const n of [-128, -77, -1, 0, 1, 42, 127]) assert.equal(bits.untwos(bits.twos(n, 8)), BigInt(n));
});

test('twos and untwos validate their input', () => {
  assert.throws(() => bits.twos(128, 8), { name: 'RangeError', message: '128 does not fit in 8 bits' });
  assert.throws(() => bits.twos(-129, 8), /does not fit in 8 bits/);
  assert.throws(() => bits.twos(1, 0), /width must be an integer from 1 to 4096/);
  assert.throws(() => bits.twos(1, 5000), RangeError);
  assert.throws(() => bits.untwos('102'), { name: 'SyntaxError', message: 'Invalid bit string "102"' });
  assert.throws(() => bits.untwos(''), SyntaxError);
  assert.throws(() => bits.untwos(101), SyntaxError);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :base converts in both directions', () => {
  const { code, out, err } = runRepl(
    ':base 255 to 16',
    ':base 255 to bin',
    ':base ff from 16',
    ':base 1/6 to 10',
    ':base 1/3 to 3',
    ':base 0.1(6) from 10',
    ':base 0xff to 2',
    ':base -7/4 to 2',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, ['ff', '11111111', '255', '0.1(6)', '0.1', '1/6', '11111111', '-1.11']);
});

test('REPL :bits runs bit operations', () => {
  const { code, out, err } = runRepl(
    ':bits and 12 10',
    ':bits xor 0xff 0b1010',
    ':bits not 5',
    ':bits shl 1 10',
    ':bits shr -5 1',
    ':bits popcount 255',
    ':bits twos -5 8',
    ':bits untwos 11111011',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, ['8 = 0b1000', '245 = 0b11110101', '-6 = -0b110', '1024 = 0b10000000000', '-3 = -0b11', '8', '11111011', '-5']);
});

test('REPL :base and :bits report usage problems and errors', () => {
  const { code, out, err } = runRepl(':base', ':base 12 to 40', ':base 2 from 2', ':bits', ':bits foo 1', ':bits and 1', ':bits twos 200 8', ':bits popcount -1');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 8);
  assert.match(err[0], /usage: :base/);
  assert.match(err[1], /base must be an integer from 2 to 36/);
  assert.match(err[2], /Invalid digit "2" for base 2/);
  assert.match(err[3], /usage: :bits/);
  assert.match(err[4], /unknown bit operation "foo"/);
  assert.match(err[5], /"and" takes 2 arguments/);
  assert.match(err[6], /200 does not fit in 8 bits/);
  assert.match(err[7], /non-negative/);
});

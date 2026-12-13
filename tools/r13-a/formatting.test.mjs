import test from 'node:test';
import assert from 'node:assert/strict';
import { toRadix, fromRadix, toRoman, fromRoman, toWords, toOrdinal, Fraction } from './calc.mjs';
import { MAX_WORDS_EXCLUSIVE } from './formatting.mjs';

const F = (text) => Fraction.parse(text);

function rng(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

test('toRadix: terminating decimals and integers', () => {
  assert.equal(toRadix(F('-25/2')), '-12.5');
  assert.equal(toRadix(F('0')), '0');
  assert.equal(toRadix(7), '7');
  assert.equal(toRadix('0.125'), '0.125');
  assert.equal(toRadix(F('1/1024'), 10), '0.0009765625');
});

test('toRadix: repeating decimals put the period in parentheses', () => {
  assert.equal(toRadix(F('1/3')), '0.(3)');
  assert.equal(toRadix(F('1/6')), '0.1(6)');
  assert.equal(toRadix(F('1/7')), '0.(142857)');
  assert.equal(toRadix(F('22/7')), '3.(142857)');
  assert.equal(toRadix(F('-1/12')), '-0.08(3)');
  assert.equal(toRadix(F('1/97')).length, 2 + 1 + 96 + 1); // "0.(" + 96 digits + ")"
});

test('toRadix in other bases', () => {
  assert.equal(toRadix(255, 16), 'ff');
  assert.equal(toRadix(F('5/6'), 2), '0.1(10)');
  assert.equal(toRadix(F('1/3'), 3), '0.1');
  assert.equal(toRadix(F('-1/10'), 2), '-0.0(0011)');
  assert.equal(toRadix(F('1/2'), 2), '0.1');
  assert.equal(toRadix(35, 36), 'z');
  assert.equal(toRadix(F('1/36'), 36), '0.1');
});

test('toRadix validates the base and caps the number of digits', () => {
  assert.throws(() => toRadix(1, 1), RangeError);
  assert.throws(() => toRadix(1, 37), RangeError);
  assert.throws(() => toRadix(1, 2.5), RangeError);
  assert.throws(() => toRadix(1, '10'), RangeError);
  assert.throws(() => toRadix(F('1/9973'), 10, { maxDigits: 100 }), /more than 100 digits/);
  assert.equal(toRadix(F('1/9973'), 10).includes('('), true);
});

test('fromRadix reads fixed and repeating expansions exactly', () => {
  assert.equal(String(fromRadix('0.(3)')), '1/3');
  assert.equal(String(fromRadix('0.1(6)')), '1/6');
  assert.equal(String(fromRadix('-12.5')), '-25/2');
  assert.equal(String(fromRadix('.5')), '1/2');
  assert.equal(String(fromRadix('5.')), '5');
  assert.equal(String(fromRadix('+7')), '7');
  assert.equal(String(fromRadix(' 3.(142857) ')), '22/7');
});

test('fromRadix: 0.(9) is exactly 1, and other bases', () => {
  assert.equal(String(fromRadix('0.(9)')), '1');
  assert.equal(String(fromRadix('0.11(01)', 2)), '5/6');
  assert.equal(String(fromRadix('-ff.8', 16)), '-511/2');
  assert.equal(String(fromRadix('FF', 16)), '255');
  assert.equal(String(fromRadix('z', 36)), '35');
});

test('fromRadix rejects malformed text and digits outside the base', () => {
  for (const bad of ['', '.', '-', '1.2.3', '0.()', '0.(3', '1e3', '--1', '1 2']) {
    assert.throws(() => fromRadix(bad), SyntaxError, JSON.stringify(bad));
  }
  assert.throws(() => fromRadix('12', 2), /Invalid digit "2" for base 2/);
  assert.throws(() => fromRadix('0.(g)', 16), SyntaxError);
  assert.throws(() => fromRadix(5), TypeError);
  assert.throws(() => fromRadix('1', 99), RangeError);
});

test('property: fromRadix(toRadix(x, b), b) equals x for random fractions and bases', () => {
  const next = rng(2024);
  for (let i = 0; i < 80; i++) {
    const base = 2 + Math.floor(next() * 35);
    const x = new Fraction(BigInt(Math.floor(next() * 2001) - 1000), BigInt(Math.floor(next() * 60) + 1));
    assert.equal(fromRadix(toRadix(x, base), base).equals(x), true, `${x} in base ${base}: ${toRadix(x, base)}`);
  }
});

test('property: the repeating part is as short as it can be (no redundant "(0)" or "(9)")', () => {
  const next = rng(5);
  for (let i = 0; i < 60; i++) {
    const x = new Fraction(BigInt(Math.floor(next() * 500)), BigInt(Math.floor(next() * 200) + 1));
    const text = toRadix(x, 10);
    assert.equal(/\(0+\)|\(9+\)/.test(text), false, text);
  }
});

test('toRoman: standard numerals', () => {
  assert.equal(toRoman(1), 'I');
  assert.equal(toRoman(4), 'IV');
  assert.equal(toRoman(9), 'IX');
  assert.equal(toRoman(14), 'XIV');
  assert.equal(toRoman(1994), 'MCMXCIV');
  assert.equal(toRoman(2024), 'MMXXIV');
  assert.equal(toRoman(3999), 'MMMCMXCIX');
});

test('toRoman rejects out-of-range and non-integer input', () => {
  for (const bad of [0, -1, 4000, 2.5, NaN, '5', 5n]) assert.throws(() => toRoman(bad), RangeError, String(bad));
});

test('fromRoman reads canonical numerals in any case', () => {
  assert.equal(fromRoman('MCMXCIV'), 1994);
  assert.equal(fromRoman('mmxxiv'), 2024);
  assert.equal(fromRoman(' XLII '), 42);
  assert.equal(fromRoman('MMMCMXCIX'), 3999);
});

test('fromRoman rejects non-canonical and invalid numerals', () => {
  for (const bad of ['IIII', 'IC', 'VX', 'IIX', 'MMMM', 'XIIII', 'ABC', '', 'I I', 'VV', 'LL']) {
    assert.throws(() => fromRoman(bad), SyntaxError, JSON.stringify(bad));
  }
  assert.throws(() => fromRoman(4), TypeError);
});

test('property: fromRoman inverts toRoman for every value from 1 to 3999', () => {
  for (let n = 1; n <= 3999; n++) assert.equal(fromRoman(toRoman(n)), n);
});

test('toWords: small numbers, tens and hyphens', () => {
  assert.equal(toWords(0), 'zero');
  assert.equal(toWords(7), 'seven');
  assert.equal(toWords(13), 'thirteen');
  assert.equal(toWords(20), 'twenty');
  assert.equal(toWords(21), 'twenty-one');
  assert.equal(toWords(99), 'ninety-nine');
  assert.equal(toWords(100), 'one hundred');
  assert.equal(toWords(101), 'one hundred one');
  assert.equal(toWords(342), 'three hundred forty-two');
});

test('toWords: thousands, millions and skipped groups', () => {
  assert.equal(toWords(1234), 'one thousand two hundred thirty-four');
  assert.equal(toWords(1000000), 'one million');
  assert.equal(toWords(100005), 'one hundred thousand five');
  assert.equal(toWords(1000001), 'one million one');
  assert.equal(toWords(12345678), 'twelve million three hundred forty-five thousand six hundred seventy-eight');
  assert.equal(toWords(2n ** 40n), 'one trillion ninety-nine billion five hundred eleven million six hundred twenty-seven thousand seven hundred seventy-six');
});

test('toWords: negatives, digit strings and the limit', () => {
  assert.equal(toWords(-7), 'minus seven');
  assert.equal(toWords('-1000'), 'minus one thousand');
  assert.equal(toWords(10n ** 33n), 'one decillion');
  assert.ok(toWords(MAX_WORDS_EXCLUSIVE - 1n).startsWith('nine hundred ninety-nine decillion'));
  assert.throws(() => toWords(MAX_WORDS_EXCLUSIVE), RangeError);
  assert.throws(() => toWords(-MAX_WORDS_EXCLUSIVE), RangeError);
  assert.throws(() => toWords(1.5), RangeError);
  assert.throws(() => toWords(true), TypeError);
});

test('toOrdinal handles the teens and the 1/2/3 endings', () => {
  assert.deepEqual([1, 2, 3, 4, 10].map(toOrdinal), ['1st', '2nd', '3rd', '4th', '10th']);
  assert.deepEqual([11, 12, 13, 14].map(toOrdinal), ['11th', '12th', '13th', '14th']);
  assert.deepEqual([21, 22, 23, 101, 111, 112, 113].map(toOrdinal), ['21st', '22nd', '23rd', '101st', '111th', '112th', '113th']);
  assert.equal(toOrdinal(0), '0th');
  assert.equal(toOrdinal(-2), '-2nd');
  assert.equal(toOrdinal(10n ** 20n + 1n), '100000000000000000001st');
  assert.throws(() => toOrdinal(1.5), RangeError);
});

test('the radix, roman and words formatters compose with Fractions from calc results', () => {
  assert.equal(toRadix(F('1/3').add(F('1/6'))), '0.5');
  assert.equal(toRoman(Number(F('7/2').add(F('1/2')).numerator)), 'IV');
  assert.equal(toWords(2 ** 20), 'one million forty-eight thousand five hundred seventy-six');
});

test('the period of 1/p has the multiplicative order of the base mod p digits', () => {
  const periodOf = (p, base = 10) => toRadix(F(`1/${p}`), base).split('(')[1].length - 1;
  assert.deepEqual([7, 11, 13, 17, 19, 23].map((p) => periodOf(p)), [6, 2, 6, 16, 18, 22]);
  assert.equal(periodOf(7, 2), 3);
  assert.equal(periodOf(5, 2), 4);
  assert.equal(toRadix(F('1/8'), 2), '0.001');
});

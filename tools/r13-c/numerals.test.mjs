import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { toRoman, fromRoman, toWords, fromWords, ordinalWords, ordinalSuffix, formatGrouped } from './calc.mjs';

// ---------------------------------------------------------------------- Roman

test('toRoman writes the standard numerals', () => {
  const known = { 1: 'I', 4: 'IV', 9: 'IX', 14: 'XIV', 40: 'XL', 90: 'XC', 400: 'CD', 900: 'CM', 1994: 'MCMXCIV', 2024: 'MMXXIV', 3888: 'MMMDCCCLXXXVIII', 3999: 'MMMCMXCIX' };
  for (const [n, roman] of Object.entries(known)) assert.equal(toRoman(Number(n)), roman, n);
  assert.equal(toRoman('58'), 'LVIII');
  assert.equal(toRoman(49n), 'XLIX');
});

test('toRoman validates its input', () => {
  assert.throws(() => toRoman(0), { name: 'RangeError', message: 'Roman numerals cover 1 to 3999' });
  assert.throws(() => toRoman(4000), RangeError);
  assert.throws(() => toRoman(-5), RangeError);
  assert.throws(() => toRoman(1.5), RangeError);
  assert.throws(() => toRoman('abc'), TypeError);
  assert.throws(() => toRoman(null), TypeError);
});

test('fromRoman inverts toRoman for every value', () => {
  for (let n = 1; n <= 3999; n++) assert.equal(fromRoman(toRoman(n)), n);
  assert.equal(fromRoman('mcmxciv'), 1994);
  assert.equal(fromRoman(' XLII '), 42);
});

test('fromRoman rejects non-canonical and malformed numerals', () => {
  for (const bad of ['IIII', 'IC', 'VX', 'XM', 'IXI', 'MMMM', 'VV', 'IIX', 'CCCC', '', 'ABC', 'X I']) {
    assert.throws(() => fromRoman(bad), { name: 'SyntaxError', message: `Invalid Roman numeral "${bad}"` }, bad);
  }
  assert.throws(() => fromRoman(12), TypeError);
});

// ---------------------------------------------------------------------- words

test('toWords spells out integers', () => {
  const known = {
    0: 'zero', 1: 'one', 13: 'thirteen', 20: 'twenty', 42: 'forty-two', 99: 'ninety-nine', 100: 'one hundred', 101: 'one hundred one',
    123: 'one hundred twenty-three', 1000: 'one thousand', 1005: 'one thousand five', 1100: 'one thousand one hundred',
    12345: 'twelve thousand three hundred forty-five', 1000000: 'one million', 1000001: 'one million one',
    '-7': 'minus seven', '-1000': 'minus one thousand',
  };
  for (const [n, words] of Object.entries(known)) assert.equal(toWords(Number(n)), words, n);
  assert.equal(toWords('2147483648'), 'two billion one hundred forty-seven million four hundred eighty-three thousand six hundred forty-eight');
});

test('toWords handles very large numbers and the limit', () => {
  assert.equal(toWords(10n ** 33n), 'one decillion');
  assert.equal(toWords(10n ** 12n + 1n), 'one trillion one');
  assert.match(toWords(10n ** 36n - 1n), /^nine hundred ninety-nine decillion .* nine hundred ninety-nine$/);
  assert.throws(() => toWords(10n ** 36n), { name: 'RangeError', message: 'Numbers must be below 10^36 in magnitude' });
  assert.throws(() => toWords(-(10n ** 36n)), RangeError);
  assert.throws(() => toWords(2 ** 60), RangeError);
  assert.throws(() => toWords(1.5), RangeError);
  assert.throws(() => toWords({}), TypeError);
});

test('the British option adds "and" before the last tens', () => {
  assert.equal(toWords(101, { and: true }), 'one hundred and one');
  assert.equal(toWords(123, { and: true }), 'one hundred and twenty-three');
  assert.equal(toWords(1005, { and: true }), 'one thousand and five');
  assert.equal(toWords(1000001, { and: true }), 'one million and one');
  assert.equal(toWords(100, { and: true }), 'one hundred');
  assert.equal(toWords(42, { and: true }), 'forty-two');
  assert.equal(toWords(1100, { and: true }), 'one thousand one hundred');
  assert.equal(toWords(-1005, { and: true }), 'minus one thousand and five');
});

test('fromWords reads the canonical wording back', () => {
  assert.equal(fromWords('one hundred twenty-three'), 123n);
  assert.equal(fromWords('minus forty-two'), -42n);
  assert.equal(fromWords('negative seven'), -7n);
  assert.equal(fromWords('Nine Hundred Ninety-Nine Thousand'), 999000n);
  assert.equal(fromWords('zero'), 0n);
  assert.equal(fromWords('one thousand and five'), 1005n);
  assert.equal(fromWords('one hundred and one'), 101n);
  assert.equal(fromWords('forty two'), 42n); // hyphens are optional
});

test('fromWords inverts toWords on a spread of values', () => {
  const values = [0n, 1n, 19n, 20n, 21n, 99n, 100n, 999n, 1000n, 1001n, 10000n, 100000n, 123456n, 1000000n, 7654321n, 10n ** 9n, 10n ** 15n + 5n, 10n ** 33n, 10n ** 36n - 1n];
  for (const v of values) {
    assert.equal(fromWords(toWords(v)), v, String(v));
    assert.equal(fromWords(toWords(v, { and: true })), v, `${v} (British)`);
    assert.equal(fromWords(toWords(-v)), -v);
  }
  for (let n = 0n; n < 2500n; n++) assert.equal(fromWords(toWords(n)), n);
});

test('fromWords rejects non-standard wording', () => {
  assert.throws(() => fromWords('twenty thirty'), { name: 'SyntaxError', message: /not the standard wording of a number \(expected "fifty"\)/ });
  assert.throws(() => fromWords('hundred'), /expected "one hundred"/);
  assert.throws(() => fromWords('one thousand one million'), /expected "one million one thousand"/);
  assert.throws(() => fromWords('one one'), SyntaxError);
  assert.throws(() => fromWords('banana'), { name: 'SyntaxError', message: 'Unknown word "banana" in "banana"' });
  assert.throws(() => fromWords(''), SyntaxError);
  assert.throws(() => fromWords('minus'), SyntaxError);
  assert.throws(() => fromWords('ninety hundred decillion'), RangeError);
  assert.throws(() => fromWords(5), TypeError);
});

// ------------------------------------------------------------------- ordinals

test('ordinalWords converts the last word', () => {
  const known = {
    1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', 8: 'eighth', 9: 'ninth', 11: 'eleventh', 12: 'twelfth', 13: 'thirteenth',
    20: 'twentieth', 21: 'twenty-first', 42: 'forty-second', 90: 'ninetieth', 100: 'one hundredth', 101: 'one hundred first',
    1000: 'one thousandth', 1001: 'one thousand first', 1000000: 'one millionth', 0: 'zeroth',
  };
  for (const [n, words] of Object.entries(known)) assert.equal(ordinalWords(Number(n)), words, n);
  assert.equal(ordinalWords(-1), 'minus first');
  assert.equal(ordinalWords('15'), 'fifteenth');
});

test('ordinalSuffix handles the teens and negatives', () => {
  const expected = ['1st', '2nd', '3rd', '4th', '5th', '10th', '11th', '12th', '13th', '14th', '21st', '22nd', '23rd', '24th', '100th', '101st', '111th', '112th', '113th', '121st'];
  const inputs = [1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 21, 22, 23, 24, 100, 101, 111, 112, 113, 121];
  assert.deepEqual(inputs.map(ordinalSuffix), expected);
  assert.equal(ordinalSuffix(-1), '-1st');
  assert.equal(ordinalSuffix(10n ** 20n + 2n), '100000000000000000002nd');
  assert.throws(() => ordinalSuffix('x'), TypeError);
});

test('Roman numerals never repeat a symbol more than three times', () => {
  for (let n = 1; n <= 3999; n++) assert.doesNotMatch(toRoman(n), /(I{4}|X{4}|C{4}|V{2}|L{2}|D{2})/, toRoman(n));
});

test('words use only known vocabulary and clean spacing', () => {
  const vocabulary = new Set(['minus', 'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'million', 'billion']);
  for (let n = -3000; n <= 3000; n += 7) {
    const words = toWords(n * 399_999);
    assert.doesNotMatch(words, /\s{2}|^\s|\s$|--/);
    for (const token of words.split(/[\s-]+/)) assert.ok(vocabulary.has(token), `${token} in "${words}"`);
  }
});

test('British wording equals the American one apart from "and"', () => {
  for (let n = 0; n <= 3000; n++) {
    assert.equal(toWords(n, { and: true }).replaceAll(' and', ''), toWords(n), String(n));
  }
});

test('ordinal suffixes and ordinal words agree', () => {
  const endings = { st: /first$/, nd: /second$/, rd: /third$/, th: /th$/ };
  for (let n = 1; n <= 300; n++) {
    const suffix = ordinalSuffix(n).replace(/^\d+/, '');
    assert.match(ordinalWords(n), endings[suffix], `${n}: ${ordinalSuffix(n)} / ${ordinalWords(n)}`);
  }
});

// ------------------------------------------------------------------- grouping

test('formatGrouped inserts separators', () => {
  assert.equal(formatGrouped(1234567), '1,234,567');
  assert.equal(formatGrouped(-1234), '-1,234');
  assert.equal(formatGrouped(999), '999');
  assert.equal(formatGrouped(1000), '1,000');
  assert.equal(formatGrouped(0), '0');
  assert.equal(formatGrouped(1234567, { separator: ' ' }), '1 234 567');
  assert.equal(formatGrouped(123456789, { size: 4, separator: '_' }), '1_2345_6789');
  assert.equal(formatGrouped(10n ** 20n), '100,000,000,000,000,000,000');
  assert.equal(formatGrouped('1234567'), '1,234,567');
  assert.equal(formatGrouped(1234, { separator: '' }), '1234');
});

test('formatGrouped validates its options', () => {
  assert.throws(() => formatGrouped(1, { size: 0 }), RangeError);
  assert.throws(() => formatGrouped(1, { size: 1.5 }), RangeError);
  assert.throws(() => formatGrouped(1, { separator: 5 }), TypeError);
  assert.throws(() => formatGrouped(1.5), RangeError);
  assert.throws(() => formatGrouped('1,234'), TypeError);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :num converts in both directions', () => {
  const { code, out, err } = runRepl(
    ':num roman 1994',
    ':num roman MCMXCIV',
    ':num words 123',
    ':num words one hundred twenty-three',
    ':num words minus forty-two',
    ':num ordinal 42',
    ':num ordinal 11',
    ':num group 1234567',
  );
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, ['MCMXCIV', '1994', 'one hundred twenty-three', '123', '-42', '42nd (forty-second)', '11th (eleventh)', '1,234,567']);
});

test('REPL :num reports usage problems and invalid input', () => {
  const { code, out, err } = runRepl(':num', ':num foo 1', ':num roman', ':num roman 4000', ':num roman IIII', ':num words banana', ':num ordinal x', ':num group 1.5');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 8);
  assert.match(err[0], /usage: :num <roman\|words/);
  assert.match(err[1], /unknown numeral operation "foo"/);
  assert.match(err[2], /usage: :num roman/);
  assert.match(err[3], /Roman numerals cover 1 to 3999/);
  assert.match(err[4], /Invalid Roman numeral "IIII"/);
  assert.match(err[5], /Unknown word "banana"/);
  assert.match(err[6], /usage: :num ordinal <integer>/);
  assert.match(err[7], /usage: :num group <integer>/);
});

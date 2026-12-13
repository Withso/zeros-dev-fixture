// Number formatting: exact radix expansions with repeating digits, Roman numerals, English words and ordinals.
//
//   toRadix(1/3, 10)      "0.(3)"          fromRadix("0.(3)", 10)  1/3
//   toRadix(5/6, 2)       "0.11(01)"       fromRadix("-ff.8", 16)  -4079/16
//   toRoman(1994)         "MCMXCIV"        fromRoman("MCMXCIV")    1994
//   toWords(1234)         "one thousand two hundred thirty-four"
//   toOrdinal(22)         "22nd"

import { Fraction } from './fraction.mjs';
import { toBigInt } from './number-theory.mjs';

export const MAX_RADIX_DIGITS = 10000;
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

function checkBase(base) {
  if (!Number.isInteger(base) || base < 2 || base > 36) throw new RangeError(`Expected a base from 2 to 36, got ${String(base)}`);
  return base;
}

/**
 * The exact expansion of a rational number in the given base (2 to 36), with the repeating part in
 * parentheses: "0.(3)", "-12.5", "0.1(6)". Throws RangeError if the period is longer than maxDigits.
 */
export function toRadix(value, base = 10, { maxDigits = MAX_RADIX_DIGITS } = {}) {
  checkBase(base);
  const f = Fraction.from(value);
  const negative = f.numerator < 0n;
  const numerator = negative ? -f.numerator : f.numerator;
  const b = BigInt(base);
  let remainder = numerator % f.denominator;
  const head = (numerator / f.denominator).toString(base);
  const digits = [];
  const seen = new Map();
  let repeatAt = -1;
  while (remainder !== 0n) {
    const key = remainder.toString();
    if (seen.has(key)) {
      repeatAt = seen.get(key);
      break;
    }
    if (digits.length >= maxDigits) throw new RangeError(`The expansion needs more than ${maxDigits} digits`);
    seen.set(key, digits.length);
    remainder *= b;
    digits.push(DIGITS[Number(remainder / f.denominator)]);
    remainder %= f.denominator;
  }
  const fixed = repeatAt < 0 ? digits.join('') : digits.slice(0, repeatAt).join('');
  const repeating = repeatAt < 0 ? '' : digits.slice(repeatAt).join('');
  const fraction = `${fixed}${repeating === '' ? '' : `(${repeating})`}`;
  return `${negative ? '-' : ''}${head}${fraction === '' ? '' : `.${fraction}`}`;
}

function digitsToBigInt(text, base, original) {
  let n = 0n;
  const b = BigInt(base);
  for (const ch of text.toLowerCase()) {
    const d = DIGITS.indexOf(ch);
    if (d < 0 || d >= base) throw new SyntaxError(`Invalid digit "${ch}" for base ${base} in ${JSON.stringify(original)}`);
    n = n * b + BigInt(d);
  }
  return n;
}

/** Parses "12.5", "-0.(3)", "ff.8" (base 16) back to an exact Fraction. The inverse of toRadix. */
export function fromRadix(text, base = 10) {
  checkBase(base);
  if (typeof text !== 'string') throw new TypeError('Expected a string');
  const m = /^\s*([+-]?)([0-9a-zA-Z]*)(?:\.([0-9a-zA-Z]*)(?:\(([0-9a-zA-Z]+)\))?)?\s*$/.exec(text);
  if (m === null) throw new SyntaxError(`Invalid number: ${JSON.stringify(text)}`);
  const [, sign, whole, fixed = '', repeating = ''] = m;
  if (whole === '' && fixed === '' && repeating === '') throw new SyntaxError(`Invalid number: ${JSON.stringify(text)}`);
  const b = BigInt(base);
  let result = new Fraction(digitsToBigInt(whole, base, text));
  const scale = b ** BigInt(fixed.length);
  if (fixed !== '') result = result.add(new Fraction(digitsToBigInt(fixed, base, text), scale));
  if (repeating !== '') {
    const period = b ** BigInt(repeating.length) - 1n;
    result = result.add(new Fraction(digitsToBigInt(repeating, base, text), scale * period));
  }
  return sign === '-' ? result.neg() : result;
}

const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];

/** The Roman numeral for an integer from 1 to 3999. */
export function toRoman(value) {
  if (!Number.isInteger(value) || value < 1 || value > 3999) throw new RangeError(`Expected an integer from 1 to 3999, got ${String(value)}`);
  let rest = value;
  let out = '';
  for (const [amount, symbol] of ROMAN) {
    while (rest >= amount) {
      out += symbol;
      rest -= amount;
    }
  }
  return out;
}

/** The integer for a Roman numeral. Only the standard (canonical) spelling is accepted: "IIII" and "IC" are errors. */
export function fromRoman(text) {
  if (typeof text !== 'string') throw new TypeError('Expected a string');
  const upper = text.trim().toUpperCase();
  if (!/^[MDCLXVI]+$/.test(upper)) throw new SyntaxError(`Invalid Roman numeral: ${JSON.stringify(text)}`);
  const values = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < upper.length; i++) {
    const v = values[upper[i]];
    total += i + 1 < upper.length && v < values[upper[i + 1]] ? -v : v;
  }
  if (total < 1 || total > 3999 || toRoman(total) !== upper) throw new SyntaxError(`Invalid Roman numeral: ${JSON.stringify(text)}`);
  return total;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion', 'octillion', 'nonillion', 'decillion'];
export const MAX_WORDS_EXCLUSIVE = 10n ** 36n;

function belowThousand(n) {
  const parts = [];
  if (n >= 100) parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
  const rest = n % 100;
  if (rest > 0) parts.push(rest < 20 ? ONES[rest] : `${TENS[Math.floor(rest / 10)]}${rest % 10 === 0 ? '' : `-${ONES[rest % 10]}`}`);
  return parts.join(' ');
}

/** An integer in English: "one thousand two hundred thirty-four", "minus seven". Magnitudes below 10^36. */
export function toWords(value) {
  const n = toBigInt(value, 'the number');
  const magnitude = n < 0n ? -n : n;
  if (magnitude >= MAX_WORDS_EXCLUSIVE) throw new RangeError('Expected a magnitude below 10^36');
  if (magnitude === 0n) return 'zero';
  const groups = [];
  for (let rest = magnitude, scale = 0; rest > 0n; rest /= 1000n, scale++) {
    const group = Number(rest % 1000n);
    if (group > 0) groups.unshift(`${belowThousand(group)}${SCALES[scale] === '' ? '' : ` ${SCALES[scale]}`}`);
  }
  return `${n < 0n ? 'minus ' : ''}${groups.join(' ')}`;
}

/** An integer with its English ordinal suffix: "1st", "2nd", "3rd", "11th", "112th". */
export function toOrdinal(value) {
  const n = toBigInt(value, 'the number');
  const magnitude = n < 0n ? -n : n;
  const lastTwo = Number(magnitude % 100n);
  const last = lastTwo % 10;
  const suffix = lastTwo >= 11 && lastTwo <= 13 ? 'th' : last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th';
  return `${n}${suffix}`;
}

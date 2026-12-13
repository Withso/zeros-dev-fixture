// Number bases and bit operations, all exact.
//
//   toBase(255, 16)              'ff'              integers of any size, bases 2 to 36
//   toBase('1/6', 10)            '0.1(6)'          fractions: the repeating part goes in parentheses
//   toBase('1/3', 3)             '0.1'
//   fromBase('0.1(6)', 10)       Fraction 1/6      reads the same notation back
//   fromBase('-ff', 16)          Fraction -255
//   parseInteger('0b1010')       10n               also 0o... and 0x... prefixes, or plain decimal
//   expansion(fraction, base)    { negative, integer, fixed, repeating } digit strings
//   bits.and / or / xor / not / shl / shr / popcount / twos / untwos
//
// Digits are lower-case 0-9a-z; input accepts either case. `bits` works on BigInts
// (negative numbers behave as infinite two's complement, like BigInt's own operators).
import { Fraction } from './rational.mjs';

export const MAX_DIGITS = 10_000; // longest digit string read or generated for a fraction
export const MAX_SHIFT = 100_000;
export const MAX_WIDTH = 4096;

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
export const BASE_NAMES = { bin: 2, binary: 2, oct: 8, octal: 8, dec: 10, decimal: 10, hex: 16, hexadecimal: 16 };

// A base from a number or one of the names bin, oct, dec, hex (also as text such as "16").
export function baseOf(value) {
  const n = typeof value === 'string' ? (BASE_NAMES[value.toLowerCase()] ?? (/^\d+$/.test(value) ? Number(value) : NaN)) : value;
  if (!Number.isInteger(n) || n < 2 || n > 36) throw new RangeError('base must be an integer from 2 to 36');
  return n;
}

function digitValue(ch, base, text) {
  const v = DIGITS.indexOf(ch.toLowerCase());
  if (v < 0 || v >= base) throw new SyntaxError(`Invalid digit "${ch}" for base ${base} in "${text}"`);
  return BigInt(v);
}

function digitsToBigInt(digits, base, text) {
  const b = BigInt(base);
  let n = 0n;
  for (const ch of digits) n = n * b + digitValue(ch, base, text);
  return n;
}

// An integer from decimal text, or text with a 0b / 0o / 0x prefix; also numbers and BigInts.
export function parseInteger(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new RangeError('Number is not a safe integer');
    return BigInt(value);
  }
  if (typeof value !== 'string') throw new TypeError('value must be an integer');
  const m = /^\s*([+-]?)(?:0([box])([0-9a-z]+)|([0-9]+))\s*$/i.exec(value);
  if (!m) throw new SyntaxError(`Invalid integer "${value}"`);
  const [, sign, prefix, prefixed, decimal] = m;
  if (decimal !== undefined && decimal.length > MAX_DIGITS) throw new RangeError(`Number has more than ${MAX_DIGITS} digits`);
  const n = prefix ? digitsToBigInt(prefixed, { b: 2, o: 8, x: 16 }[prefix.toLowerCase()], value) : BigInt(decimal);
  return sign === '-' ? -n : n;
}

// The digits of |value| in `base`: the integer part, the fixed fractional digits and the
// repeating digits (empty when the expansion terminates).
export function expansion(value, base = 10) {
  const b = baseOf(base);
  const f = Fraction.from(value);
  const negative = f.sign < 0;
  const num = negative ? -f.num : f.num;
  const integer = (num / f.den).toString(b);
  let remainder = num % f.den;
  const digits = [];
  const seen = new Map();
  let start = -1;
  const bb = BigInt(b);
  while (remainder !== 0n) {
    if (seen.has(remainder)) {
      start = seen.get(remainder);
      break;
    }
    if (digits.length >= MAX_DIGITS) throw new RangeError(`Expansion is longer than ${MAX_DIGITS} digits`);
    seen.set(remainder, digits.length);
    remainder *= bb;
    digits.push(DIGITS[Number(remainder / f.den)]);
    remainder %= f.den;
  }
  const cut = start < 0 ? digits.length : start;
  return { negative, integer, fixed: digits.slice(0, cut).join(''), repeating: digits.slice(cut).join('') };
}

// Text in `base`. Accepts BigInts, numbers, fractions and text ("255", "1/6", "0.25", "0xff").
export function toBase(value, base = 10) {
  const b = baseOf(base);
  let f;
  if (typeof value === 'string' && /^\s*[+-]?0[box]/i.test(value)) f = Fraction.from(parseInteger(value));
  else f = Fraction.from(value);
  const { negative, integer, fixed, repeating } = expansion(f, b);
  let out = integer;
  if (fixed || repeating) out += `.${fixed}${repeating ? `(${repeating})` : ''}`;
  return negative ? `-${out}` : out;
}

// Reads "ff", "-1010", "0.1(6)", ".5" or "1.2(34)" in `base` as an exact Fraction.
export function fromBase(text, base = 10) {
  const b = baseOf(base);
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  const m = /^\s*([+-]?)([0-9a-z]*)(?:\.([0-9a-z]*)(?:\(([0-9a-z]+)\))?)?\s*$/i.exec(text);
  if (!m || (m[2] === '' && !m[3] && !m[4])) throw new SyntaxError(`Invalid number "${text}" in base ${b}`);
  const [, sign, intDigits, fixed = '', repeating = ''] = m;
  if (intDigits.length + fixed.length + repeating.length > MAX_DIGITS) {
    throw new RangeError(`Number has more than ${MAX_DIGITS} digits`);
  }
  const bb = BigInt(b);
  let value = new Fraction(digitsToBigInt(intDigits, b, text));
  const scale = bb ** BigInt(fixed.length);
  if (fixed) value = value.add(new Fraction(digitsToBigInt(fixed, b, text), scale));
  if (repeating) {
    value = value.add(new Fraction(digitsToBigInt(repeating, b, text), scale * (bb ** BigInt(repeating.length) - 1n)));
  }
  return sign === '-' ? value.neg() : value;
}

// ------------------------------------------------------------------- bit operations

function shiftCount(n) {
  const k = parseInteger(n);
  if (k < 0n || k > BigInt(MAX_SHIFT)) throw new RangeError(`shift must be between 0 and ${MAX_SHIFT}`);
  return k;
}

export const bits = {
  and: (a, b) => parseInteger(a) & parseInteger(b),
  or: (a, b) => parseInteger(a) | parseInteger(b),
  xor: (a, b) => parseInteger(a) ^ parseInteger(b),
  not: (a) => ~parseInteger(a),
  shl: (a, n) => parseInteger(a) << shiftCount(n),
  shr: (a, n) => parseInteger(a) >> shiftCount(n), // arithmetic: rounds towards minus infinity
  popcount(a) {
    const n = parseInteger(a);
    if (n < 0n) throw new RangeError('popcount needs a non-negative integer');
    return n.toString(2).replaceAll('0', '').length;
  },
  // Two's complement bit string of exactly `width` bits.
  twos(a, width) {
    const n = parseInteger(a);
    const w = Number(width);
    if (!Number.isInteger(w) || w < 1 || w > MAX_WIDTH) throw new RangeError(`width must be an integer from 1 to ${MAX_WIDTH}`);
    const limit = 1n << BigInt(w - 1);
    if (n < -limit || n >= limit) throw new RangeError(`${n} does not fit in ${w} bits`);
    return (n < 0n ? n + (1n << BigInt(w)) : n).toString(2).padStart(w, '0');
  },
  // The signed integer a two's complement bit string stands for.
  untwos(text) {
    if (typeof text !== 'string' || !/^[01]+$/.test(text) || text.length > MAX_WIDTH) {
      throw new SyntaxError(`Invalid bit string "${text}"`);
    }
    const n = BigInt(`0b${text}`);
    return text[0] === '1' ? n - (1n << BigInt(text.length)) : n;
  },
};

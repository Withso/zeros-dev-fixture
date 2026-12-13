// Number bases and bitwise operations on exact integers. Functions accept numbers (safe
// integers) or BigInts and return BigInts, except toBase, which returns text.
//
// Bitwise operators follow BigInt semantics: negative numbers behave as two's complement of
// unlimited width, so bitAnd(-1, 255) is 255n. Use toUnsigned / toSigned for a fixed width.
//
// Wrong JavaScript types throw TypeError; text that is not a number in the base, bad bases and
// widths, and out-of-range arguments throw BaseError, a CalcError.

import { BaseError } from './errors.mjs';

const MAX_BITS = 1024;
const MAX_SHIFT = 100000;
const MAX_DIGITS = 10000;
const PREFIXES = { 2: '0b', 8: '0o', 16: '0x' };
const PREFIX_BASE = { b: 2, o: 8, x: 16 };

function big(x, name = 'argument') {
  if (typeof x === 'bigint') return x;
  if (typeof x !== 'number') throw new TypeError(`${name} must be a number or a BigInt`);
  if (!Number.isInteger(x)) throw new TypeError(`${name} must be an integer`);
  if (!Number.isSafeInteger(x)) throw new BaseError(`${name} is too large for a number; pass a BigInt`);
  return BigInt(x);
}

function baseArgument(base) {
  if (!Number.isInteger(base)) throw new TypeError('base must be an integer');
  if (base < 2 || base > 36) throw new BaseError(`base must be between 2 and 36, got ${base}`);
  return base;
}

function bitsArgument(bits) {
  if (!Number.isInteger(bits)) throw new TypeError('bits must be an integer');
  if (bits < 1 || bits > MAX_BITS) throw new BaseError(`bits must be between 1 and ${MAX_BITS}, got ${bits}`);
  return bits;
}

function nonNegative(x, name) {
  const n = big(x, name);
  if (n < 0n) throw new BaseError(`${name} must not be negative, got ${n}`);
  return n;
}

// Text for n in the given base (2 to 36, default 10). Options: prefix (add 0b, 0o or 0x; bases
// 2, 8 and 16 only), uppercase, width (zero-pad the digits to at least this many), and group
// (put "_" between groups of this many digits, counted from the right).
export function toBase(n, base = 10, { prefix = false, uppercase = false, width = 0, group = 0 } = {}) {
  const value = big(n, 'n');
  baseArgument(base);
  if (!Number.isInteger(width) || width < 0) throw new TypeError('width must be a non-negative integer');
  if (!Number.isInteger(group) || group < 0) throw new TypeError('group must be a non-negative integer');
  if (prefix && !PREFIXES[base]) throw new BaseError(`there is no prefix for base ${base}; prefixes exist for 2, 8 and 16`);
  let digits = (value < 0n ? -value : value).toString(base);
  if (uppercase) digits = digits.toUpperCase();
  digits = digits.padStart(width, '0');
  if (group > 0) digits = digits.replace(new RegExp(`\\B(?=(?:[0-9a-zA-Z]{${group}})+$)`, 'g'), '_');
  return `${value < 0n ? '-' : ''}${prefix ? PREFIXES[base] : ''}${digits}`;
}

function parseDigits(body, base, original) {
  if (body === '') throw new BaseError(`no digits in '${original}'`);
  if (body.length > MAX_DIGITS) throw new BaseError(`'${original.slice(0, 20)}...' has more than ${MAX_DIGITS} characters`);
  if (body.startsWith('_') || body.endsWith('_') || body.includes('__')) {
    throw new BaseError(`'_' may only separate digits in '${original}'`);
  }
  let result = 0n;
  const radix = BigInt(base);
  for (const ch of body) {
    if (ch === '_') continue;
    const digit = parseInt(ch, 36);
    if (!/[0-9a-z]/i.test(ch) || digit >= base) throw new BaseError(`'${ch}' is not a digit in base ${base}`);
    result = result * radix + BigInt(digit);
  }
  return result;
}

// Reads text in the given base (2 to 36). Accepts a sign, the matching prefix for bases 2, 8
// and 16 (0b, 0o, 0x), digits in either case, and "_" between digits.
export function fromBase(text, base = 10) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  baseArgument(base);
  const trimmed = text.trim();
  const sign = /^[+-]/.exec(trimmed)?.[0] ?? '';
  let body = trimmed.slice(sign.length);
  if (PREFIXES[base] && body.slice(0, 2).toLowerCase() === PREFIXES[base]) body = body.slice(2);
  const value = parseDigits(body, base, trimmed);
  return sign === '-' ? -value : value;
}

// Reads an integer literal: decimal, or 0x / 0b / 0o prefixed; a sign and "_" separators are allowed.
export function parseInteger(text) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  const trimmed = text.trim();
  const sign = /^[+-]/.exec(trimmed)?.[0] ?? '';
  const body = trimmed.slice(sign.length);
  const prefixed = /^0([xXbBoO])(.*)$/.exec(body);
  const value = prefixed ? parseDigits(prefixed[2], PREFIX_BASE[prefixed[1].toLowerCase()], trimmed) : parseDigits(body, 10, trimmed);
  return sign === '-' ? -value : value;
}

// The unsigned value of n in `bits` bits, wrapping around: toUnsigned(-1, 8) is 255n.
export function toUnsigned(n, bits) {
  return BigInt.asUintN(bitsArgument(bits), big(n, 'n'));
}

// The two's-complement signed value of n read in `bits` bits: toSigned(255, 8) is -1n.
export function toSigned(n, bits) {
  return BigInt.asIntN(bitsArgument(bits), big(n, 'n'));
}

export const bitAnd = (a, b) => big(a, 'a') & big(b, 'b');
export const bitOr = (a, b) => big(a, 'a') | big(b, 'b');
export const bitXor = (a, b) => big(a, 'a') ^ big(b, 'b');

// Bitwise NOT: -n - 1. With `bits`, the complement within that width: bitNot(5, 8) is 250n.
export function bitNot(n, bits) {
  const value = big(n, 'n');
  return bits === undefined ? ~value : BigInt.asUintN(bitsArgument(bits), ~value);
}

function shiftCount(k) {
  const count = big(k, 'count');
  if (count < 0n || count > BigInt(MAX_SHIFT)) throw new BaseError(`shift count must be between 0 and ${MAX_SHIFT}, got ${count}`);
  return count;
}

export const shiftLeft = (n, k) => big(n, 'n') << shiftCount(k);
// Arithmetic: negative numbers round toward minus infinity, so shiftRight(-5, 1) is -3n.
export const shiftRight = (n, k) => big(n, 'n') >> shiftCount(k);

// The number of 1 bits in a non-negative integer.
export function popcount(n) {
  return BigInt(nonNegative(n, 'n').toString(2).replaceAll('0', '').length);
}

// The number of bits needed for a non-negative integer (0 for 0).
export function bitLength(n) {
  const value = nonNegative(n, 'n');
  return value === 0n ? 0n : BigInt(value.toString(2).length);
}

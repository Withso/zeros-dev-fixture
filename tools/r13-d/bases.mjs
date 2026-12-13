// Number bases from 2 to 36, with exact fractions.
//
//   toBase(255, 16)                  -> "ff"
//   toBase(255, 2, { group: 4 })     -> "1111_1111"
//   toBase(new Rational(1n, 3n))     -> "0.(3)"        a repeating part is shown in parentheses
//   toBase(0.1, 2)                   -> "0.0(0011)"    a number is read as its shortest decimal
//   fromBase("0.(3)")                -> 0.3333333333333333
//   fromBase("0.(3)", 10, { exact: true }) -> Rational 1/3
//   convertBase("ff", 16, 2)         -> "11111111"
//
// Everything runs on BigInt and Rational, so integers of any size and fractions such as
// 1/7 expand exactly. Digits above 9 are the letters a-z (read in either case).

import { Rational } from "./rational.mjs";
import { CalcError } from "./errors.mjs";

const DEFAULT_MAX_DIGITS = 64;
const MAX_DIGITS_LIMIT = 10_000;
const PREFIXES = { 2: "0b", 8: "0o", 16: "0x" };

function checkBase(base) {
  if (!Number.isInteger(base) || base < 2 || base > 36) {
    throw new CalcError(`Base must be an integer from 2 to 36 but got ${base}`);
  }
  return base;
}

const digitChar = (d) => Number(d).toString(36);

// The digits of |value| in `base` as { negative, integer, prefix, repeat, truncated }:
// `prefix` are the fraction digits before the repeating block, `repeat` the repeating block
// (empty when the expansion ends), and `truncated` is true when more than `maxDigits`
// fraction digits would be needed to reach the end or the repeat.
export function expansion(value, base = 10, { maxDigits = DEFAULT_MAX_DIGITS } = {}) {
  checkBase(base);
  if (!Number.isInteger(maxDigits) || maxDigits < 0 || maxDigits > MAX_DIGITS_LIMIT) {
    throw new CalcError(`maxDigits must be an integer from 0 to ${MAX_DIGITS_LIMIT}`);
  }
  if (typeof value === "number" && !Number.isFinite(value)) throw new CalcError("Cannot convert a non-finite number");
  const r = Rational.from(value);
  const b = BigInt(base);
  const magnitude = r.abs();
  let rest = magnitude.num % magnitude.den;
  const digits = [];
  const seen = new Map();
  let repeatAt = -1;
  while (rest !== 0n && digits.length < maxDigits) {
    if (seen.has(rest)) {
      repeatAt = seen.get(rest);
      break;
    }
    seen.set(rest, digits.length);
    rest *= b;
    digits.push(digitChar(rest / magnitude.den));
    rest %= magnitude.den;
  }
  if (rest !== 0n && repeatAt < 0 && seen.has(rest)) repeatAt = seen.get(rest);
  const truncated = rest !== 0n && repeatAt < 0;
  return {
    negative: r.sign < 0,
    integer: (magnitude.num / magnitude.den).toString(base),
    prefix: (repeatAt < 0 ? digits : digits.slice(0, repeatAt)).join(""),
    repeat: repeatAt < 0 ? "" : digits.slice(repeatAt).join(""),
    truncated,
  };
}

function groupDigits(text, size) {
  const parts = [];
  for (let end = text.length; end > 0; end -= size) parts.unshift(text.slice(Math.max(0, end - size), end));
  return parts.join("_");
}

// Writes a number (a number, BigInt or Rational) in `base`. Options: `prefix: true` adds
// 0b, 0o or 0x for base 2, 8 or 16; `group: n` separates the integer digits in groups of n
// with "_"; `maxDigits` bounds the fraction digits (default 64) and a longer expansion
// ends in "...".
export function toBase(value, base = 10, { prefix = false, group = 0, maxDigits = DEFAULT_MAX_DIGITS } = {}) {
  if (!Number.isInteger(group) || group < 0) throw new CalcError("group must be a non-negative integer");
  const e = expansion(value, base, { maxDigits });
  let text = group > 0 ? groupDigits(e.integer, group) : e.integer;
  if (e.prefix !== "" || e.repeat !== "" || e.truncated) {
    text += "." + e.prefix + (e.repeat === "" ? "" : `(${e.repeat})`) + (e.truncated ? "..." : "");
  }
  return (e.negative ? "-" : "") + (prefix && PREFIXES[base] ? PREFIXES[base] : "") + text;
}

function digitValue(ch, base, text) {
  const d = /[0-9a-z]/i.test(ch) ? parseInt(ch, 36) : NaN;
  if (!(d < base)) throw new CalcError(`Invalid digit "${ch}" for base ${base} in "${text}"`);
  return BigInt(d);
}

function digitsToBigInt(digits, base, text) {
  let n = 0n;
  for (const ch of digits) n = n * BigInt(base) + digitValue(ch, base, text);
  return n;
}

// Reads text such as "ff", "-0x1F", "1111_1111", "10.1" or "0.(3)" in `base` (default 10).
// The matching prefix (0b for base 2, 0o for 8, 0x for 16) is optional. Returns a number,
// or a Rational with { exact: true }. A parenthesized block after the point repeats forever.
export function fromBase(text, base = 10, { exact = false } = {}) {
  checkBase(base);
  if (typeof text !== "string") throw new TypeError("expected a string");
  const m = /^([+-]?)(?:0([xob]))?([0-9a-z_]*)(?:\.([0-9a-z_]*)(?:\(([0-9a-z_]*)\))?)?$/i.exec(text.trim());
  let [, sign, marker, whole, fraction, repeat] = m ?? [];
  if (!m) throw new CalcError(`Invalid number "${text}" for base ${base}`);
  if (marker !== undefined && PREFIXES[base]?.[1] !== marker.toLowerCase()) {
    whole = marker + whole; // "0b1" in base 16 is just the digits 0, b and 1
  }
  fraction ??= "";
  repeat ??= "";
  for (const part of [whole, fraction, repeat]) {
    if (/^_|_$|__/.test(part)) throw new CalcError(`Misplaced "_" in "${text}"`);
  }
  [whole, fraction, repeat] = [whole, fraction, repeat].map((part) => part.replaceAll("_", ""));
  if (whole + fraction + repeat === "") throw new CalcError(`Invalid number "${text}" for base ${base}`);
  if (text.includes("(") && repeat === "") throw new CalcError(`Empty repeating block in "${text}"`);
  const b = BigInt(base);
  let value = new Rational(digitsToBigInt(whole, base, text));
  if (fraction !== "") {
    value = value.add(new Rational(digitsToBigInt(fraction, base, text), b ** BigInt(fraction.length)));
  }
  if (repeat !== "") {
    const scale = b ** BigInt(fraction.length);
    value = value.add(new Rational(digitsToBigInt(repeat, base, text), scale * (b ** BigInt(repeat.length) - 1n)));
  }
  if (sign === "-") value = value.neg();
  return exact ? value : value.toNumber();
}

// Rewrites a number from one base to another, exactly: convertBase("ff", 16, 2) is "11111111".
export function convertBase(text, from, to, options = {}) {
  return toBase(fromBase(text, from, { exact: true }), to, options);
}

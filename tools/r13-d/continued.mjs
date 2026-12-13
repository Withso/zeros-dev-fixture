// Continued fractions: [a0; a1, a2, ...] = a0 + 1/(a1 + 1/(a2 + ...)).
//
//   continuedFraction(new Rational(355n, 113n))   -> [3n, 7n, 16n]
//   continuedFraction(3.14159)                    -> the terms of 314159/100000
//   fromContinuedFraction([3, 7, 16])             -> Rational 355/113
//   convergents(Math.PI, { count: 4 })            -> [3, 22/7, 333/106, 355/113]
//   bestApproximation(Math.PI, 1000)              -> 355/113  (best with denominator <= 1000)
//   sqrtContinuedFraction(14)                     -> { a0: 3n, period: [1n, 2n, 1n, 6n] }
//   pell(61)                                      -> { x: 1766319049n, y: 226153980n }
//
// Everything is exact BigInt arithmetic. A Number is read as its shortest decimal, like
// Rational.from, so 0.1 is 1/10 and its expansion is [0; 10].

import { Rational } from "./rational.mjs";
import { CalcError } from "./errors.mjs";
import { isqrt } from "./numtheory.mjs";

export const DEFAULT_MAX_TERMS = 1000;

function toRational(value) {
  if (typeof value === "number" && !Number.isFinite(value)) throw new CalcError("Cannot expand a non-finite number");
  if (!(value instanceof Rational) && typeof value !== "bigint" && typeof value !== "number") {
    throw new TypeError("expected a number, BigInt or Rational");
  }
  return Rational.from(value);
}

function toInteger(value, what) {
  if (typeof value === "bigint") return value;
  if (value instanceof Rational && value.den === 1n) return value.num;
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  throw new CalcError(`${what} must be an integer but got ${value}`);
}

function checkMaxTerms(maxTerms) {
  if (!Number.isInteger(maxTerms) || maxTerms < 1) throw new CalcError("maxTerms must be a positive integer");
}

function floorDiv(a, b) {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

// The terms of the (canonical) expansion of a number, BigInts. The first may be negative, the
// others are at least 1, and the last is above 1 unless there is only one. More than
// `maxTerms` terms throws, or with `truncate: true` stops after the first `maxTerms`.
export function continuedFraction(value, { maxTerms = DEFAULT_MAX_TERMS, truncate = false } = {}) {
  checkMaxTerms(maxTerms);
  return expand(toRational(value), maxTerms, truncate);
}

// The terms of r; at maxTerms either stop (truncate) or throw.
function expand(r, maxTerms, truncate) {
  let [n, d] = [r.num, r.den];
  const terms = [];
  while (d !== 0n) {
    if (terms.length === maxTerms) {
      if (truncate) break;
      throw new CalcError(`The expansion has more than ${maxTerms} terms`);
    }
    const q = floorDiv(n, d);
    terms.push(q);
    [n, d] = [d, n - q * d];
  }
  return terms;
}

function checkTerms(terms) {
  if (!Array.isArray(terms) || terms.length === 0) throw new CalcError("Expected a non-empty list of terms");
  return terms.map((t, i) => {
    const n = toInteger(t, "A term");
    if (i > 0 && n < 1n) throw new CalcError(`Term ${i} must be at least 1 but got ${n}`);
    return n;
  });
}

// The value of [a0; a1, ..., an] as an exact Rational.
export function fromContinuedFraction(terms) {
  const list = checkTerms(terms);
  let result = new Rational(list.at(-1));
  for (let i = list.length - 2; i >= 0; i--) result = new Rational(list[i]).add(Rational.from(1).div(result));
  return result;
}

// The convergents h_k / k_k of a number or of a list of terms, in order. `count` keeps only
// the first `count` of them (the expansion of a number is cut there, never an error).
export function convergents(valueOrTerms, { count = DEFAULT_MAX_TERMS } = {}) {
  checkMaxTerms(count);
  const terms = Array.isArray(valueOrTerms)
    ? checkTerms(valueOrTerms).slice(0, count)
    : expand(toRational(valueOrTerms), count, count < DEFAULT_MAX_TERMS);
  const out = [];
  let [h0, k0, h1, k1] = [0n, 1n, 1n, 0n];
  for (const a of terms) {
    [h0, k0, h1, k1] = [h1, k1, a * h1 + h0, a * k1 + k0];
    out.push(new Rational(h1, k1));
  }
  return out;
}

// The fraction closest to `value` whose denominator is at most maxDenominator (semiconvergents
// included); ties go to the convergent.
export function bestApproximation(value, maxDenominator) {
  const r = toRational(value);
  const limit = toInteger(maxDenominator, "maxDenominator");
  if (limit < 1n) throw new CalcError(`maxDenominator must be at least 1 but got ${limit}`);
  if (r.den <= limit) return r;
  let [p0, q0, p1, q1] = [0n, 1n, 1n, 0n];
  let [n, d] = [r.num, r.den];
  for (;;) {
    const a = floorDiv(n, d);
    const q2 = q0 + a * q1;
    if (q2 > limit) break;
    [p0, q0, p1, q1] = [p1, q1, p0 + a * p1, q2];
    [n, d] = [d, n - a * d];
  }
  const k = (limit - q0) / q1;
  const semi = new Rational(p0 + k * p1, q0 + k * q1);
  const conv = new Rational(p1, q1);
  return conv.sub(r).abs().compare(semi.sub(r).abs()) <= 0 ? conv : semi;
}

function positiveInteger(n, what) {
  const v = toInteger(n, what);
  if (v < 1n) throw new CalcError(`${what} must be a positive integer but got ${v}`);
  return v;
}

// The expansion of sqrt(n) as { a0, period }: a0 + 1/(p1 + 1/(p2 + ... repeating)). The period
// is empty when n is a perfect square.
export function sqrtContinuedFraction(n) {
  const value = positiveInteger(n, "n");
  const a0 = isqrt(value);
  if (a0 * a0 === value) return { a0, period: [] };
  const period = [];
  let [m, d, a] = [0n, 1n, a0];
  while (a !== 2n * a0) {
    m = d * a - m;
    d = (value - m * m) / d;
    a = (a0 + m) / d;
    period.push(a);
  }
  return { a0, period };
}

// The smallest solution in positive integers of Pell's equation x^2 - n*y^2 = 1, as BigInts.
// A perfect square has none.
export function pell(n) {
  const value = positiveInteger(n, "n");
  const { a0, period } = sqrtContinuedFraction(value);
  if (period.length === 0) throw new CalcError(`x^2 - ${value}*y^2 = 1 has no solution in positive integers (${value} is a perfect square)`);
  const length = period.length;
  const count = length % 2 === 0 ? length : 2 * length; // convergent number `count` (1-based) solves it
  let [h0, k0, h1, k1] = [0n, 1n, 1n, 0n];
  for (let i = 0; i < count; i++) {
    const a = i === 0 ? a0 : period[(i - 1) % length];
    [h0, k0, h1, k1] = [h1, k1, a * h1 + h0, a * k1 + k0];
  }
  return { x: h1, y: k1 };
}

// The first `count` terms of the expansion of e: [2; 1, 2, 1, 1, 4, 1, 1, 6, ...].
export function eContinuedFraction(count) {
  if (!Number.isInteger(count) || count < 1 || count > DEFAULT_MAX_TERMS) {
    throw new CalcError(`count must be an integer from 1 to ${DEFAULT_MAX_TERMS}`);
  }
  return Array.from({ length: count }, (_, k) => (k === 0 ? 2n : k % 3 === 2 ? BigInt((2 * (k + 1)) / 3) : 1n));
}

// "[3; 7, 15, 1]", "[5]", or "[1; (2)]" for { a0, period }.
export function formatContinuedFraction(termsOrSqrt) {
  if (Array.isArray(termsOrSqrt)) {
    const terms = termsOrSqrt.map((t) => String(toInteger(t, "A term")));
    if (terms.length === 0) throw new CalcError("Expected a non-empty list of terms");
    return terms.length === 1 ? `[${terms[0]}]` : `[${terms[0]}; ${terms.slice(1).join(", ")}]`;
  }
  const { a0, period } = termsOrSqrt;
  return period.length === 0 ? `[${a0}]` : `[${a0}; (${period.join(", ")})]`;
}

// Reads "[3; 7, 15, 1]" (the semicolon may be a comma) into an array of BigInts.
export function parseContinuedFraction(text) {
  if (typeof text !== "string") throw new TypeError("expected a string");
  const m = /^\s*\[\s*([^\]]*?)\s*\]\s*$/.exec(text);
  if (!m || m[1] === "") throw new CalcError(`Invalid continued fraction "${text}"`);
  const parts = m[1].split(/\s*[;,]\s*/);
  const terms = parts.map((part) => {
    if (!/^[+-]?\d+$/.test(part)) throw new CalcError(`Invalid term "${part}" in "${text}"`);
    return BigInt(part);
  });
  return checkTerms(terms);
}

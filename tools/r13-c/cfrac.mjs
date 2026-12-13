// Exact continued fractions.
//
//   continuedFraction('415/93')            [4n, 2n, 6n, 7n]       terms of a rational (any Fraction input)
//   fromContinuedFraction([4, 2, 6, 7])    Fraction 415/93
//   convergents('415/93')                  [4, 9/2, 58/13, 415/93] as Fractions
//   approximate('3.14159265', 1000)        Fraction 355/113       best approximation with denominator <= 1000
//   sqrtContinuedFraction(23)              { first: 4n, period: [1n, 3n, 1n, 8n] }
//   pell(61)                               { x: 1766319049n, y: 226153980n }   least x^2 - 61*y^2 = 1
//   formatContinuedFraction / parseContinuedFraction / formatPeriodic     "[4; 2, 6, 7]" text
//
// Everything is computed with BigInts, so there is no rounding anywhere.
import { Fraction } from './rational.mjs';
import { isqrt } from './numtheory.mjs';

export const MAX_PERIOD = 100_000; // longest square-root period handled

const floorDiv = (n, d) => {
  const q = n / d;
  return n % d !== 0n && n < 0n !== d < 0n ? q - 1n : q;
};

function toInteger(value, label) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new RangeError(`${label} must be a safe integer`);
    return BigInt(value);
  }
  if (typeof value === 'string' && /^\s*[+-]?\d+\s*$/.test(value)) return BigInt(value.trim());
  throw new TypeError(`${label} must be an integer`);
}

// The terms [a0; a1, a2, ...] of a rational number: a0 is the floor, the others are >= 1,
// and the last term is greater than 1 unless there is only one term.
export function continuedFraction(value) {
  const f = Fraction.from(value);
  const terms = [];
  let n = f.num;
  let d = f.den;
  while (d !== 0n) {
    const a = floorDiv(n, d);
    terms.push(a);
    [n, d] = [d, n - a * d];
  }
  return terms;
}

function checkTerms(terms) {
  if (!Array.isArray(terms) || terms.length === 0) throw new TypeError('terms must be a non-empty array');
  const t = terms.map((term, i) => toInteger(term, `term ${i}`));
  if (t.slice(1).some((a) => a < 1n)) throw new RangeError('terms after the first must be positive integers');
  return t;
}

// The successive convergents p/q of a list of terms.
function convergentsOfTerms(terms) {
  const out = [];
  let [p1, q1, p2, q2] = [1n, 0n, 0n, 1n]; // p_{-1}/q_{-1} and p_{-2}/q_{-2}
  for (const a of terms) {
    [p1, q1, p2, q2] = [a * p1 + p2, a * q1 + q2, p1, q1];
    out.push(new Fraction(p1, q1));
  }
  return out;
}

export function fromContinuedFraction(terms) {
  return convergentsOfTerms(checkTerms(terms)).at(-1);
}

export function convergents(value) {
  return convergentsOfTerms(continuedFraction(value));
}

// The fraction closest to `value` whose denominator is at most `maxDenominator`
// (ties go to the smaller denominator). Looks at the last convergent and the best semiconvergent.
export function approximate(value, maxDenominator) {
  const f = Fraction.from(value);
  const limit = toInteger(maxDenominator, 'maxDenominator');
  if (limit < 1n) throw new RangeError('maxDenominator must be at least 1');
  if (f.den <= limit) return f;
  let [p1, q1, p2, q2] = [1n, 0n, 0n, 1n];
  for (const a of continuedFraction(f)) {
    const [p, q] = [a * p1 + p2, a * q1 + q2];
    if (q > limit) {
      const candidates = [new Fraction(p1, q1)];
      const m = (limit - q2) / q1;
      if (m >= 1n) candidates.push(new Fraction(m * p1 + p2, m * q1 + q2));
      const error = (c) => c.sub(f).abs();
      return candidates.reduce((best, c) => {
        const cmp = error(c).cmp(error(best));
        return cmp < 0 || (cmp === 0 && c.den < best.den) ? c : best;
      });
    }
    [p1, q1, p2, q2] = [p, q, p1, q1];
  }
  return f; // not reached: the denominator of f exceeds the limit, so some term overflows it
}

// sqrt(n) = [first; (period)] for a non-negative integer n; the period is empty for perfect squares.
export function sqrtContinuedFraction(n) {
  const value = toInteger(n, 'n');
  if (value < 0n) throw new RangeError('n must be a non-negative integer');
  const first = isqrt(value);
  if (first * first === value) return { first, period: [] };
  const period = [];
  let [m, d, a] = [0n, 1n, first];
  do {
    m = d * a - m;
    d = (value - m * m) / d;
    a = (first + m) / d;
    period.push(a);
    if (period.length > MAX_PERIOD) throw new RangeError(`The period of sqrt(${value}) is longer than ${MAX_PERIOD} terms`);
  } while (a !== 2n * first);
  return { first, period };
}

// The least positive solution of the Pell equation x^2 - n*y^2 = 1 (n a positive non-square).
export function pell(n) {
  const value = toInteger(n, 'n');
  const { first, period } = sqrtContinuedFraction(value < 0n ? 0n : value);
  if (value < 1n || period.length === 0) throw new RangeError('n must be a positive non-square integer');
  const terms = [first];
  for (let k = 0; k < 2; k++) terms.push(...period);
  let [p1, q1, p2, q2] = [1n, 0n, 0n, 1n];
  for (const a of terms) {
    [p1, q1, p2, q2] = [a * p1 + p2, a * q1 + q2, p1, q1];
    if (p1 * p1 - value * q1 * q1 === 1n) return { x: p1, y: q1 };
  }
  throw new Error('unreachable: a Pell solution appears within two periods'); // pragma: no cover
}

// "[4; 2, 6, 7]" (a single term prints as "[4]").
export function formatContinuedFraction(terms) {
  const t = checkTerms(terms);
  return t.length === 1 ? `[${t[0]}]` : `[${t[0]}; ${t.slice(1).join(', ')}]`;
}

// "[4; (1, 3, 1, 8)]" for { first, period } from sqrtContinuedFraction.
export function formatPeriodic({ first, period }) {
  return period.length === 0 ? `[${first}]` : `[${first}; (${period.join(', ')})]`;
}

// Reads "[4; 2, 6, 7]", "[4, 2, 6, 7]", "4; 2, 6, 7" or "[4]" into an array of BigInts.
export function parseContinuedFraction(text) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  const inner = text.trim().replace(/^\[/, '').replace(/\]$/, '');
  const parts = inner.split(/[;,]/).map((p) => p.trim());
  if (parts.some((p) => !/^[+-]?\d+$/.test(p))) throw new SyntaxError(`Invalid continued fraction "${text}"`);
  const terms = parts.map(BigInt);
  if (terms.slice(1).some((a) => a < 1n)) throw new RangeError('terms after the first must be positive integers');
  return terms;
}

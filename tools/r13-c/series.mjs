// Exact sums, products, closed forms and linear recurrences.
//
//   sumSeries('k^2', 'k', 1, 10)             Fraction 385        sum of an expression over an integer range
//   productSeries('k', 'k', 1, 20)           Fraction 20!        product (empty product is 1)
//   closedFormSum('k^2')                     Polynomial in n     sum_{k=1..n} k^2 = (1/3)n^3 + (1/2)n^2 + (1/6)n
//   arithmeticSum(first, difference, terms)  geometricSum(first, ratio)   infinite sum when |ratio| < 1
//   recurrenceTerms([0, 1], [1, 1], 10)      first terms of a(n) = c1*a(n-1) + c2*a(n-2) + ...
//   nthTerm([0, 1], [1, 1], 1000)            a single term of an integer recurrence by matrix powers
//   characteristicPolynomial([1, 1])         x^2 - x - 1
//
// Terms are evaluated with the exact rational evaluator, so the results are exact.
import { parse } from './parser.mjs';
import { evaluateExact } from './exact.mjs';
import { Fraction, bitLength } from './rational.mjs';
import { Polynomial } from './polynomial.mjs';
import { fit } from './regression.mjs';

export const MAX_TERMS = 2000;
export const MAX_BITS = 100_000;

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

function integerArg(value, label) {
  const f = Fraction.from(value);
  if (!f.isInteger) throw new RangeError(`${label} must be an integer`);
  return f.num;
}

function checkSize(f) {
  if (bitLength(f.num) > MAX_BITS || bitLength(f.den) > MAX_BITS) {
    throw new RangeError('Result is too large for exact arithmetic');
  }
  return f;
}

// Folds `step(accumulator, term)` over expression(variable = from..to).
function fold(expression, variable, from, to, vars, initial, step) {
  if (typeof expression !== 'string') throw new TypeError('expression must be a string');
  if (typeof variable !== 'string' || !/^[A-Za-z_]\w*$/.test(variable)) throw new TypeError('variable must be a name');
  const a = integerArg(from, 'from');
  const b = integerArg(to, 'to');
  if (b - a + 1n > BigInt(MAX_TERMS)) throw new RangeError(`At most ${MAX_TERMS} terms are supported`);
  const ast = parse(expression, { raw: true });
  let acc = initial;
  for (let k = a; k <= b; k++) {
    acc = checkSize(step(acc, evaluateExact(ast, { ...vars, [variable]: new Fraction(k) })));
  }
  return acc;
}

// sum of `expression` for `variable` = from, from+1, ..., to (0 when to < from).
export function sumSeries(expression, variable, from, to, { vars = {} } = {}) {
  return fold(expression, variable, from, to, vars, ZERO, (acc, term) => acc.add(term));
}

export function productSeries(expression, variable, from, to, { vars = {} } = {}) {
  return fold(expression, variable, from, to, vars, ONE, (acc, term) => acc.mul(term));
}

// The polynomial S(n) = sum_{k=1..n} expression(k) for a polynomial expression in `variable`.
export function closedFormSum(expression, variable = 'k') {
  const p = Polynomial.parse(expression, variable);
  if (p.isZero) return new Polynomial();
  const degree = p.degree + 1;
  const points = [];
  let total = ZERO;
  for (let n = 0; n <= degree; n++) {
    if (n > 0) total = total.add(p.evaluate(n));
    points.push([n, total]);
  }
  return fit(points, degree).polynomial; // degree + 1 points: exact interpolation
}

// first + (first + d) + ... for `terms` terms.
export function arithmeticSum(first, difference, terms) {
  const n = integerArg(terms, 'terms');
  if (n < 0n) throw new RangeError('terms must not be negative');
  const a = Fraction.from(first);
  const d = Fraction.from(difference);
  return checkSize(a.mul(2).add(d.mul(n - 1n)).mul(n).div(2));
}

// The sum first + first*r + first*r^2 + ... of an infinite geometric series.
export function geometricSum(first, ratio) {
  const a = Fraction.from(first);
  const r = Fraction.from(ratio);
  if (a.sign === 0) return ZERO;
  if (r.abs().cmp(1) >= 0) throw new RangeError('The series diverges (|ratio| must be less than 1)');
  return a.div(ONE.sub(r));
}

function checkRecurrence(initial, coefficients) {
  if (!Array.isArray(initial) || !Array.isArray(coefficients)) throw new TypeError('initial values and coefficients must be arrays');
  if (initial.length === 0) throw new RangeError('A recurrence needs at least one coefficient');
  if (initial.length !== coefficients.length) {
    throw new RangeError(`Expected ${coefficients.length} initial values (one per coefficient), got ${initial.length}`);
  }
}

// The first `count` terms of a(n) = c1*a(n-1) + c2*a(n-2) + ... + ck*a(n-k) as Fractions.
export function recurrenceTerms(initial, coefficients, count) {
  checkRecurrence(initial, coefficients);
  const n = Number(count);
  if (!Number.isInteger(n) || n < 0 || n > MAX_TERMS) throw new RangeError(`count must be an integer from 0 to ${MAX_TERMS}`);
  const c = coefficients.map((x) => Fraction.from(x));
  const terms = initial.map((x) => Fraction.from(x));
  while (terms.length < n) {
    const at = terms.length;
    terms.push(checkSize(c.reduce((acc, ck, j) => acc.add(ck.mul(terms[at - 1 - j])), ZERO)));
  }
  return terms.slice(0, n);
}

// Term number `index` (counting from 0) of an integer recurrence, using matrix powers.
export function nthTerm(initial, coefficients, index) {
  checkRecurrence(initial, coefficients);
  const k = initial.length;
  const toBig = (x, label) => integerArg(x, label);
  const c = coefficients.map((x) => toBig(x, 'coefficients must be integers; each coefficient'));
  const a = initial.map((x) => toBig(x, 'initial values must be integers; each value'));
  const n = integerArg(index, 'index');
  if (n < 0n) throw new RangeError('index must not be negative');
  if (n < BigInt(k)) return a[Number(n)];
  const weight = c.reduce((s, x) => s + (x < 0n ? -x : x), 1n);
  if (n * BigInt(bitLength(weight)) > BigInt(4 * MAX_BITS)) throw new RangeError('Term is too large to compute');
  const mul = (x, y) => x.map((row) => y[0].map((_, j) => row.reduce((s, v, t) => s + v * y[t][j], 0n)));
  // Companion matrix: state (a(m), ..., a(m-k+1)) -> (a(m+1), ..., a(m-k+2)).
  let base = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === 0 ? c[j] : i - 1 === j ? 1n : 0n)));
  let e = n - BigInt(k - 1);
  let result = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? 1n : 0n)));
  while (e > 0n) {
    if (e & 1n) result = mul(result, base);
    e >>= 1n;
    if (e > 0n) base = mul(base, base);
  }
  const state = [...a].reverse(); // (a(k-1), ..., a(0))
  return result[0].reduce((s, v, j) => s + v * state[j], 0n);
}

// x^k - c1*x^(k-1) - ... - ck.
export function characteristicPolynomial(coefficients) {
  if (!Array.isArray(coefficients) || coefficients.length === 0) throw new RangeError('A recurrence needs at least one coefficient');
  const k = coefficients.length;
  const cs = Array(k + 1).fill(ZERO);
  cs[k] = ONE;
  coefficients.forEach((c, j) => {
    cs[k - 1 - j] = Fraction.from(c).neg();
  });
  return new Polynomial(cs);
}

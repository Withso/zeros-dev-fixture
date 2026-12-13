// Probability: exact discrete distributions and the normal distribution.
//
//   binomialPmf(n, k, p), binomialCdf(n, k, p)         exact Fractions
//   hypergeometricPmf(population, successes, draws, k) exact Fraction
//   geometricPmf(k, p), geometricCdf(k, p)             exact Fractions (k = trial of the first success)
//   Distribution                                       a finite distribution with Fraction values and probabilities
//   normalPdf, normalCdf, normalQuantile               floating point

import { Fraction } from './fraction.mjs';
import { binomial } from './number-theory.mjs';

export const MAX_TRIALS = 5000;
export const MAX_SUPPORT_PRODUCT = 250000;
const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

function probability(value, what = 'probability') {
  const p = Fraction.from(value);
  if (p.sign() < 0 || p.compare(ONE) > 0) throw new RangeError(`Expected the ${what} to be between 0 and 1, got ${p}`);
  return p;
}

function count(value, what, { max = Infinity, min = 0 } = {}) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`Expected ${what} to be an integer from ${min}${max === Infinity ? '' : ` to ${max}`}, got ${String(value)}`);
  }
  return value;
}

/** P(X = k) for X ~ Binomial(n, p): the number of successes in n independent trials. */
export function binomialPmf(n, k, p) {
  count(n, 'n', { max: MAX_TRIALS });
  count(k, 'k');
  const q = probability(p);
  if (k > n) return ZERO;
  return new Fraction(binomial(n, k)).mul(q.pow(k)).mul(ONE.sub(q).pow(n - k));
}

/** P(X <= k) for X ~ Binomial(n, p). */
export function binomialCdf(n, k, p) {
  count(n, 'n', { max: MAX_TRIALS });
  if (!Number.isInteger(k)) throw new RangeError(`Expected k to be an integer, got ${String(k)}`);
  probability(p);
  if (k < 0) return ZERO;
  let sum = ZERO;
  for (let i = 0; i <= Math.min(k, n); i++) sum = sum.add(binomialPmf(n, i, p));
  return sum;
}

/** P(X = k) when drawing `draws` items without replacement from a population holding `successes` successes. */
export function hypergeometricPmf(population, successes, draws, k) {
  count(population, 'the population size');
  count(successes, 'the number of successes', { max: population });
  count(draws, 'the number of draws', { max: population });
  count(k, 'k');
  if (k > successes || k > draws || draws - k > population - successes) return ZERO;
  return new Fraction(binomial(successes, k) * binomial(population - successes, draws - k), binomial(population, draws));
}

/** P(the first success is on trial k) for k = 1, 2, ... with success probability p. */
export function geometricPmf(k, p) {
  count(k, 'k');
  const q = probability(p);
  if (k < 1) return ZERO;
  if (q.isZero()) return ZERO;
  return ONE.sub(q).pow(k - 1).mul(q);
}

/** P(the first success is on trial k or earlier). */
export function geometricCdf(k, p) {
  count(k, 'k');
  const q = probability(p);
  return k < 1 ? ZERO : ONE.sub(ONE.sub(q).pow(k));
}

/** A finite probability distribution. Values and probabilities are exact; the probabilities must sum to 1. */
export class Distribution {
  /** `entries` is an array of [value, probability] pairs; equal values are merged and zero probabilities dropped. */
  constructor(entries) {
    if (!Array.isArray(entries) || entries.some((e) => !Array.isArray(e) || e.length !== 2)) {
      throw new TypeError('Expected an array of [value, probability] pairs');
    }
    const merged = new Map();
    for (const [value, prob] of entries) {
      const v = Fraction.from(value);
      const p = Fraction.from(prob);
      if (p.sign() < 0) throw new RangeError(`Probabilities must not be negative, got ${p}`);
      const key = v.toString();
      merged.set(key, { value: v, prob: (merged.get(key)?.prob ?? ZERO).add(p) });
    }
    const list = [...merged.values()].filter((e) => !e.prob.isZero()).sort((a, b) => a.value.compare(b.value));
    const total = list.reduce((acc, e) => acc.add(e.prob), ZERO);
    if (!total.equals(ONE)) throw new RangeError(`Probabilities must sum to 1, got ${total}`);
    this.outcomes = Object.freeze(list.map((e) => Object.freeze([e.value, e.prob])));
    Object.freeze(this);
  }

  /** Each of the values equally likely. */
  static uniform(values) {
    if (!Array.isArray(values) || values.length === 0) throw new TypeError('Expected a non-empty array of values');
    const share = new Fraction(1n, BigInt(values.length));
    return new Distribution(values.map((v) => [v, share]));
  }

  /** A fair die with the given number of sides: 1 to sides. */
  static die(sides = 6) {
    count(sides, 'the number of sides', { min: 1, max: MAX_TRIALS });
    return Distribution.uniform(Array.from({ length: sides }, (_, i) => i + 1));
  }

  /** 1 with probability p, otherwise 0. */
  static bernoulli(p) {
    const q = probability(p);
    return new Distribution([[0, ONE.sub(q)], [1, q]]);
  }

  /** The number of successes in n trials. */
  static binomial(n, p) {
    count(n, 'n', { max: MAX_TRIALS });
    probability(p);
    return new Distribution(Array.from({ length: n + 1 }, (_, k) => [k, binomialPmf(n, k, p)]));
  }

  get support() {
    return this.outcomes.map(([value]) => value);
  }

  /** P(X = x). */
  pmf(x) {
    const v = Fraction.from(x);
    return this.outcomes.find(([value]) => value.equals(v))?.[1] ?? ZERO;
  }

  /** P(X <= x). */
  cdf(x) {
    const v = Fraction.from(x);
    return this.outcomes.filter(([value]) => value.compare(v) <= 0).reduce((acc, [, p]) => acc.add(p), ZERO);
  }

  /** The smallest value whose cdf is at least p (0 < p <= 1). */
  quantile(p) {
    const target = probability(p);
    if (target.isZero()) throw new RangeError('Expected a probability above 0');
    let running = ZERO;
    for (const [value, prob] of this.outcomes) {
      running = running.add(prob);
      if (running.compare(target) >= 0) return value;
    }
    return this.outcomes[this.outcomes.length - 1][0];
  }

  /** The expected value of fn(X) (fn gets and returns exact values; default: X itself). */
  expectation(fn = (x) => x) {
    if (typeof fn !== 'function') throw new TypeError('Expected a function');
    return this.outcomes.reduce((acc, [value, prob]) => acc.add(Fraction.from(fn(value)).mul(prob)), ZERO);
  }

  mean() {
    return this.expectation();
  }

  /** E[X^2] - E[X]^2, exact. */
  variance() {
    const m = this.mean();
    return this.expectation((x) => x.mul(x)).sub(m.mul(m));
  }

  /** The standard deviation as a floating-point number. */
  stddev() {
    return Math.sqrt(this.variance().toNumber());
  }

  /** The distribution of X + Y for independent X (this) and Y (other). */
  convolve(other) {
    if (!(other instanceof Distribution)) throw new TypeError('Expected a Distribution');
    if (this.outcomes.length * other.outcomes.length > MAX_SUPPORT_PRODUCT) {
      throw new RangeError('The distributions are too large to combine');
    }
    const entries = [];
    for (const [a, pa] of this.outcomes) for (const [b, pb] of other.outcomes) entries.push([a.add(b), pa.mul(pb)]);
    return new Distribution(entries);
  }

  /** The distribution of the sum of n independent copies of this one (n >= 1). */
  repeat(n) {
    count(n, 'the number of copies', { min: 1, max: 1000 });
    let result = this;
    for (let i = 1; i < n; i++) result = result.convolve(this);
    return result;
  }

  /** The value at position u in [0, 1): feed it Math.random() to draw a sample. */
  sample(u) {
    if (typeof u !== 'number' || !(u >= 0 && u < 1)) throw new RangeError('Expected a number in [0, 1)');
    let running = ZERO;
    for (const [value, prob] of this.outcomes) {
      running = running.add(prob);
      if (running.toNumber() > u) return value.toNumber();
    }
    return this.outcomes[this.outcomes.length - 1][0].toNumber();
  }

  toString() {
    return this.outcomes.map(([value, prob]) => `${value}: ${prob}`).join(', ');
  }
}

const SQRT_2PI = Math.sqrt(2 * Math.PI);

// erf by the all-positive series 2/sqrt(pi) * exp(-x^2) * sum 2^n x^(2n+1) / (1*3*...*(2n+1)), for |x| < 2.5.
function erfSeries(x) {
  let term = x;
  let sum = x;
  for (let n = 1; n < 200; n++) {
    term *= (2 * x * x) / (2 * n + 1);
    sum += term;
    if (Math.abs(term) < 1e-17 * Math.abs(sum)) break;
  }
  return (2 / Math.sqrt(Math.PI)) * Math.exp(-x * x) * sum;
}

// erfc for x >= 2.5 by its continued fraction (accurate in the far tail).
function erfcTail(x) {
  let t = x;
  for (let k = 80; k >= 1; k--) t = x + k / 2 / t;
  return Math.exp(-x * x) / (Math.sqrt(Math.PI) * t);
}

function erfc(x) {
  if (x < 0) return 2 - erfc(-x);
  return x < 2.5 ? 1 - erfSeries(x) : erfcTail(x);
}

function checkNumber(value, what) {
  if (typeof value !== 'number' || Number.isNaN(value)) throw new TypeError(`Expected ${what} to be a number`);
}

function checkSigma(sigma) {
  checkNumber(sigma, 'sigma');
  if (!(sigma > 0) || !Number.isFinite(sigma)) throw new RangeError('Expected sigma to be a positive finite number');
}

/** The normal density at x. */
export function normalPdf(x, mu = 0, sigma = 1) {
  checkNumber(x, 'x');
  checkNumber(mu, 'mu');
  checkSigma(sigma);
  const z = (x - mu) / sigma;
  return Math.exp(-0.5 * z * z) / (sigma * SQRT_2PI);
}

/** P(X <= x) for X ~ Normal(mu, sigma), accurate to near double precision including the tails. */
export function normalCdf(x, mu = 0, sigma = 1) {
  checkNumber(x, 'x');
  checkNumber(mu, 'mu');
  checkSigma(sigma);
  return 0.5 * erfc(-(x - mu) / (sigma * Math.SQRT2));
}

/** The x with normalCdf(x) = p, for 0 < p < 1 (found by bisection). */
export function normalQuantile(p, mu = 0, sigma = 1) {
  checkNumber(p, 'p');
  checkNumber(mu, 'mu');
  checkSigma(sigma);
  if (!(p > 0 && p < 1)) throw new RangeError('Expected p to be strictly between 0 and 1');
  let lo = -40;
  let hi = 40;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (normalCdf(mid) < p) lo = mid;
    else hi = mid;
  }
  return mu + sigma * ((lo + hi) / 2);
}

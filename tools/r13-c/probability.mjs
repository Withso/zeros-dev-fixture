// Exact discrete probability distributions.
//
//   Distribution.dice(2, 6)                   sum of two six-sided dice
//   Distribution.binomial(10, '1/2')          successes in 10 fair trials
//   Distribution.hypergeometric(52, 13, 5)    hearts in a 5-card hand
//   Distribution.uniform([1, 2, 3])           also bernoulli(p), fromWeights([[value, weight], ...])
//   Distribution.parse('2d6')                 or 'binomial 10 1/2', 'hyper 52 13 5', 'uniform 1,2,3', 'bernoulli 1/3'
//   pmf(x) cdf(x) atLeast(x) between(a, b) probability(predicate)      probabilities as Fractions
//   mean() variance() stddev() mode() quantile(q) expectation(fn)
//   add(other) times(n) map(fn)               sums of independent variables / transformed outcomes
//
// Outcomes and probabilities are Fractions, so every answer is exact: the chance of rolling
// a 7 with two dice is 1/6, not 0.16666666666666666.
import { Fraction } from './rational.mjs';
import { binomial } from './numtheory.mjs';

export const MAX_SUPPORT = 2000; // most distinct outcomes a distribution may have
export const MAX_WORK = 250_000; // most outcome pairs combined by one add()

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);

const sum = (values) => values.reduce((a, b) => a.add(b), ZERO);

function probabilityArg(p, label = 'p') {
  const f = Fraction.from(p);
  if (f.sign < 0 || f.cmp(1) > 0) throw new RangeError(`${label} must be between 0 and 1`);
  return f;
}

function sizeArg(value, label, min = 0, max = MAX_SUPPORT) {
  const f = Fraction.from(value);
  if (!f.isInteger || f.num < BigInt(min) || f.num > BigInt(max)) {
    throw new RangeError(`${label} must be an integer from ${min} to ${max}`);
  }
  return Number(f.num);
}

export class Distribution {
  #entries; // [value, probability][] sorted by value, probabilities > 0 summing to 1

  // `weights` is an array of [value, weight] pairs; equal values merge and weights are normalised.
  constructor(weights) {
    if (!Array.isArray(weights) || weights.length === 0) throw new RangeError('A distribution needs at least one outcome');
    const merged = new Map();
    for (const pair of weights) {
      if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('each outcome must be a [value, weight] pair');
      const value = Fraction.from(pair[0]);
      const weight = Fraction.from(pair[1]);
      if (weight.sign < 0) throw new RangeError('weights must not be negative');
      const key = value.toString();
      const entry = merged.get(key);
      if (entry) entry[1] = entry[1].add(weight);
      else merged.set(key, [value, weight]);
    }
    const positive = [...merged.values()].filter(([, w]) => w.sign > 0);
    const total = sum(positive.map(([, w]) => w));
    if (total.sign === 0) throw new RangeError('At least one weight must be positive');
    if (positive.length > MAX_SUPPORT) throw new RangeError(`A distribution may have at most ${MAX_SUPPORT} outcomes`);
    this.#entries = positive.sort((a, b) => a[0].cmp(b[0])).map(([v, w]) => [v, w.div(total)]);
    Object.freeze(this);
  }

  static fromWeights(weights) {
    return new Distribution(weights);
  }

  static uniform(values) {
    if (!Array.isArray(values)) throw new TypeError('values must be an array');
    return new Distribution(values.map((v) => [v, 1]));
  }

  static bernoulli(p) {
    const q = probabilityArg(p);
    return new Distribution([[0, ONE.sub(q)], [1, q]]);
  }

  static binomial(n, p) {
    const trials = sizeArg(n, 'n');
    const q = probabilityArg(p);
    const failure = ONE.sub(q);
    return new Distribution(Array.from({ length: trials + 1 }, (_, k) => [k, new Fraction(binomial(trials, k)).mul(q.pow(k)).mul(failure.pow(trials - k))]));
  }

  // k successes in `draws` draws without replacement from `population` items holding `successes` successes.
  static hypergeometric(population, successes, draws) {
    const N = sizeArg(population, 'population', 0, 1_000_000);
    const K = sizeArg(successes, 'successes', 0, N);
    const n = sizeArg(draws, 'draws', 0, N);
    if (N === 0) throw new RangeError('population must be at least 1');
    const weights = [];
    for (let k = Math.max(0, n - (N - K)); k <= Math.min(K, n); k++) {
      weights.push([k, new Fraction(binomial(K, k) * binomial(N - K, n - k))]);
    }
    return new Distribution(weights);
  }

  static dice(count, sides) {
    const c = sizeArg(count, 'dice', 1, 1000);
    const s = sizeArg(sides, 'sides', 1);
    return Distribution.uniform(Array.from({ length: s }, (_, i) => i + 1)).times(c);
  }

  // "2d6", "d20", "binomial 10 1/2", "hypergeometric 52 13 5" (or "hyper"), "uniform 1,2,3", "bernoulli 1/3".
  static parse(text) {
    if (typeof text !== 'string') throw new TypeError('text must be a string');
    const t = text.trim();
    const dice = /^(\d*)d(\d+)$/i.exec(t);
    if (dice) return Distribution.dice(dice[1] === '' ? 1 : dice[1], dice[2]);
    const [name, ...args] = t.split(/\s+/);
    const need = (count, usage) => {
      if (args.length !== count) throw new SyntaxError(`usage: ${usage}`);
    };
    switch (name.toLowerCase()) {
      case 'binomial':
        need(2, 'binomial <n> <p>');
        return Distribution.binomial(args[0], args[1]);
      case 'hypergeometric':
      case 'hyper':
        need(3, 'hypergeometric <population> <successes> <draws>');
        return Distribution.hypergeometric(...args);
      case 'bernoulli':
        need(1, 'bernoulli <p>');
        return Distribution.bernoulli(args[0]);
      case 'dice':
        need(2, 'dice <count> <sides>');
        return Distribution.dice(...args);
      case 'uniform':
        if (args.length === 0) throw new SyntaxError('usage: uniform <a,b,c,...>');
        return Distribution.uniform(args.join('').split(',').filter((s) => s !== ''));
      default:
        throw new SyntaxError(`Unknown distribution "${t}" (try 2d6, binomial, hypergeometric, bernoulli or uniform)`);
    }
  }

  get size() {
    return this.#entries.length;
  }

  // [[value, probability], ...] in increasing order of value.
  entries() {
    return this.#entries.map(([v, p]) => [v, p]);
  }

  get min() {
    return this.#entries[0][0];
  }

  get max() {
    return this.#entries.at(-1)[0];
  }

  pmf(x) {
    const v = Fraction.from(x);
    return this.#entries.find(([value]) => value.equals(v))?.[1] ?? ZERO;
  }

  // P(X <= x)
  cdf(x) {
    const v = Fraction.from(x);
    return sum(this.#entries.filter(([value]) => value.cmp(v) <= 0).map(([, p]) => p));
  }

  // P(X >= x)
  atLeast(x) {
    const v = Fraction.from(x);
    return sum(this.#entries.filter(([value]) => value.cmp(v) >= 0).map(([, p]) => p));
  }

  // P(a <= X <= b)
  between(a, b) {
    const [lo, hi] = [Fraction.from(a), Fraction.from(b)];
    return sum(this.#entries.filter(([value]) => value.cmp(lo) >= 0 && value.cmp(hi) <= 0).map(([, p]) => p));
  }

  // The probability that predicate(value) holds, where value is a Fraction.
  probability(predicate) {
    if (typeof predicate !== 'function') throw new TypeError('predicate must be a function');
    return sum(this.#entries.filter(([value]) => predicate(value)).map(([, p]) => p));
  }

  // E[fn(X)] (a Fraction); fn receives a Fraction and may return anything Fraction.from accepts.
  expectation(fn = (x) => x) {
    return sum(this.#entries.map(([value, p]) => Fraction.from(fn(value)).mul(p)));
  }

  mean() {
    return this.expectation();
  }

  variance() {
    const m = this.mean();
    return this.expectation((x) => x.sub(m).pow(2));
  }

  stddev() {
    return Math.sqrt(this.variance().toNumber());
  }

  // The most likely outcome(s), in increasing order.
  mode() {
    const best = this.#entries.reduce((m, [, p]) => (p.cmp(m) > 0 ? p : m), ZERO);
    return this.#entries.filter(([, p]) => p.equals(best)).map(([v]) => v);
  }

  // The smallest outcome x with P(X <= x) >= q.
  quantile(q) {
    const target = probabilityArg(q, 'q');
    let total = ZERO;
    for (const [value, p] of this.#entries) {
      total = total.add(p);
      if (total.cmp(target) >= 0) return value;
    }
    return this.max;
  }

  // The distribution of X + Y for an independent Y.
  add(other) {
    if (!(other instanceof Distribution)) throw new TypeError('other must be a Distribution');
    const mine = this.#entries;
    const theirs = other.#entries;
    if (mine.length * theirs.length > MAX_WORK) throw new RangeError('Distribution is too large to compute');
    const merged = new Map();
    for (const [a, p] of mine) {
      for (const [b, q] of theirs) {
        const value = a.add(b);
        const key = value.toString();
        const prev = merged.get(key);
        if (prev) prev[1] = prev[1].add(p.mul(q));
        else merged.set(key, [value, p.mul(q)]);
        if (merged.size > MAX_SUPPORT) throw new RangeError(`A distribution may have at most ${MAX_SUPPORT} outcomes`);
      }
    }
    return new Distribution([...merged.values()]);
  }

  // The sum of n independent copies.
  times(n) {
    const count = sizeArg(n, 'n', 1, 1000);
    let result = null;
    let base = this;
    let e = count;
    while (e > 0) {
      if (e & 1) result = result ? result.add(base) : base;
      e >>= 1;
      if (e > 0) base = base.add(base);
    }
    return result;
  }

  // The distribution of fn(X); fn receives a Fraction.
  map(fn) {
    if (typeof fn !== 'function') throw new TypeError('fn must be a function');
    return new Distribution(this.#entries.map(([v, p]) => [fn(v), p]));
  }

  // "2: 1/36" lines, one per outcome.
  toString() {
    return this.#entries.map(([v, p]) => `${v}: ${p}`).join('\n');
  }

  toJSON() {
    return Object.fromEntries(this.#entries.map(([v, p]) => [v.toString(), p.toString()]));
  }
}

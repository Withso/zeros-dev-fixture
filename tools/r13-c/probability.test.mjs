import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Distribution as D, Fraction } from './calc.mjs';

const S = String;
const total = (d) => d.entries().reduce((a, [, p]) => a.add(p), new Fraction(0n));

// --------------------------------------------------------------- construction

test('fromWeights normalises weights and merges equal outcomes', () => {
  const d = D.fromWeights([[1, 2], [2, 1], [1, 1], [3, 0]]);
  assert.deepEqual(d.entries().map(([v, p]) => [S(v), S(p)]), [['1', '3/4'], ['2', '1/4']]);
  assert.equal(d.size, 2);
  assert.equal(S(d.min), '1');
  assert.equal(S(d.max), '2');
  assert.equal(S(D.fromWeights([['1/2', '1/3'], [1.5, '2/3']]).mean()), '7/6');
});

test('construction validates its input', () => {
  assert.throws(() => D.fromWeights([]), RangeError);
  assert.throws(() => D.fromWeights('x'), RangeError);
  assert.throws(() => D.fromWeights([[1]]), TypeError);
  assert.throws(() => D.fromWeights([[1, -1], [2, 2]]), /weights must not be negative/);
  assert.throws(() => D.fromWeights([[1, 0]]), /At least one weight must be positive/);
  assert.throws(() => D.fromWeights(Array.from({ length: 2001 }, (_, i) => [i, 1])), /at most 2000 outcomes/);
  assert.throws(() => D.uniform('abc'), TypeError);
});

test('a Distribution is immutable and serialises to JSON', () => {
  const d = D.uniform([1, 2, 3]);
  assert.ok(Object.isFrozen(d));
  d.entries().pop(); // entries() hands out a copy
  assert.equal(d.size, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(d)), { 1: '1/3', 2: '1/3', 3: '1/3' });
  assert.equal(d.toString(), '1: 1/3\n2: 1/3\n3: 1/3');
});

// ----------------------------------------------------------------- factories

test('bernoulli and uniform distributions', () => {
  const b = D.bernoulli('1/3');
  assert.equal(S(b.pmf(1)), '1/3');
  assert.equal(S(b.pmf(0)), '2/3');
  assert.equal(S(b.mean()), '1/3');
  assert.equal(S(b.variance()), '2/9');
  assert.equal(D.bernoulli(1).size, 1);
  assert.equal(S(D.uniform([1, 2, 3, 4, 5, 6]).variance()), '35/12');
  assert.throws(() => D.bernoulli(2), /p must be between 0 and 1/);
  assert.throws(() => D.bernoulli(-1), RangeError);
});

test('binomial distribution matches known values', () => {
  const b = D.binomial(10, '1/2');
  assert.equal(S(b.pmf(5)), '63/256');
  assert.equal(S(b.cdf(5)), '319/512');
  assert.equal(S(b.mean()), '5');
  assert.equal(S(b.variance()), '5/2');
  assert.equal(S(D.binomial(4, '1/3').pmf(2)), '8/27');
  assert.equal(D.binomial(0, '1/2').size, 1);
  assert.equal(S(D.binomial(5, 0).pmf(0)), '1');
  assert.throws(() => D.binomial(-1, '1/2'), RangeError);
  assert.throws(() => D.binomial(5, '3/2'), RangeError);
  assert.throws(() => D.binomial(2.5, '1/2'), RangeError);
});

test('binomial mean and variance are n*p and n*p*(1-p)', () => {
  for (const [n, p] of [[7, '1/5'], [20, '3/4'], [50, '1/10'], [100, '2/7']]) {
    const d = D.binomial(n, p);
    const q = new Fraction(1n).sub(p);
    assert.equal(S(total(d)), '1');
    assert.equal(S(d.mean()), S(Fraction.from(p).mul(n)));
    assert.equal(S(d.variance()), S(Fraction.from(p).mul(q).mul(n)));
  }
});

test('hypergeometric distribution matches card probabilities', () => {
  const h = D.hypergeometric(52, 13, 5);
  assert.equal(S(h.pmf(0)), '2109/9520');
  assert.equal(S(total(h)), '1');
  assert.equal(S(h.mean()), '5/4');
  assert.equal(S(h.variance()), '235/272');
  assert.equal(h.size, 6);
  assert.equal(S(D.hypergeometric(10, 10, 3).pmf(3)), '1'); // every item is a success
  assert.equal(S(D.hypergeometric(5, 4, 4).min), '3'); // at least 3 of the 4 draws must succeed
  assert.throws(() => D.hypergeometric(10, 11, 3), RangeError);
  assert.throws(() => D.hypergeometric(10, 5, 11), RangeError);
  assert.throws(() => D.hypergeometric(0, 0, 0), /population must be at least 1/);
});

test('dice distributions', () => {
  const d = D.dice(2, 6);
  assert.equal(S(d.pmf(7)), '1/6');
  assert.equal(S(d.pmf(2)), '1/36');
  assert.equal(S(d.pmf(13)), '0');
  assert.equal(S(d.mean()), '7');
  assert.equal(S(d.variance()), '35/6');
  assert.equal(d.size, 11);
  assert.equal(S(D.dice(1, 20).mean()), '21/2');
  assert.equal(S(D.dice(3, 6).pmf(10)), '1/8'); // 27 of 216 ways
  assert.equal(S(D.dice(100, 6).mean()), '350');
  assert.throws(() => D.dice(0, 6), RangeError);
  assert.throws(() => D.dice(2, 0), RangeError);
  assert.throws(() => D.dice(1000, 100), /too large to compute/);
});

// ------------------------------------------------------------------- queries

test('pmf, cdf, atLeast and between are exact and consistent', () => {
  const d = D.dice(2, 6);
  assert.equal(S(d.cdf(7)), '7/12');
  assert.equal(S(d.atLeast(7)), '7/12');
  assert.equal(S(d.cdf(1)), '0');
  assert.equal(S(d.cdf(12)), '1');
  assert.equal(S(d.cdf(100)), '1');
  assert.equal(S(d.atLeast(13)), '0');
  assert.equal(S(d.between(6, 8)), '4/9');
  assert.equal(S(d.between(8, 6)), '0');
  assert.equal(S(d.cdf('7.5')), '7/12');
  for (let x = 2; x <= 12; x++) assert.equal(S(d.cdf(x).add(d.atLeast(x + 1))), '1');
});

test('probability and expectation take functions of the outcome', () => {
  const d = D.dice(2, 6);
  assert.equal(S(d.probability((x) => x.num % 2n === 0n)), '1/2');
  assert.equal(S(d.probability((x) => x.cmp(10) >= 0)), '1/6');
  assert.equal(S(d.expectation((x) => x.mul(x))), '329/6'); // Var + mean^2 = 35/6 + 49
  assert.equal(S(d.expectation()), '7');
  assert.throws(() => d.probability(5), TypeError);
});

test('mode and quantile', () => {
  assert.deepEqual(D.dice(2, 6).mode().map(S), ['7']);
  assert.deepEqual(D.uniform([3, 1, 2]).mode().map(S), ['1', '2', '3']);
  assert.deepEqual(D.binomial(10, '1/2').mode().map(S), ['5']);
  assert.equal(S(D.dice(2, 6).quantile('1/2')), '7');
  assert.equal(S(D.dice(2, 6).quantile(0)), '2');
  assert.equal(S(D.dice(2, 6).quantile(1)), '12');
  assert.equal(S(D.dice(2, 6).quantile('0.95')), '11');
  assert.throws(() => D.dice(2, 6).quantile(2), RangeError);
});

test('stddev is the square root of the variance', () => {
  assert.ok(Math.abs(D.dice(2, 6).stddev() - Math.sqrt(35 / 6)) < 1e-12);
  assert.equal(D.uniform([5]).stddev(), 0);
});

// ----------------------------------------------------------------- combining

test('add convolves independent distributions', () => {
  const d6 = D.dice(1, 6);
  const sum = d6.add(d6);
  assert.equal(S(sum.pmf(7)), '1/6');
  assert.equal(S(sum.mean()), '7');
  const mixed = D.dice(1, 4).add(D.bernoulli('1/2'));
  assert.equal(S(mixed.pmf(1)), '1/8');
  assert.equal(S(mixed.pmf(3)), '1/4');
  assert.equal(S(total(mixed)), '1');
  assert.throws(() => d6.add(5), TypeError);
});

test('mean and variance add for independent sums', () => {
  const a = D.binomial(6, '1/3');
  const b = D.uniform([1, 5, 9]);
  const c = a.add(b);
  assert.equal(S(c.mean()), S(a.mean().add(b.mean())));
  assert.equal(S(c.variance()), S(a.variance().add(b.variance())));
});

test('times sums n copies and matches repeated add', () => {
  const coin = D.bernoulli('1/2');
  assert.deepEqual(D.binomial(8, '1/2').entries().map(([v, p]) => [S(v), S(p)]), coin.times(8).entries().map(([v, p]) => [S(v), S(p)]));
  const d = D.uniform([1, 2, 4]);
  assert.equal(S(d.times(3).pmf(7)), S(d.add(d).add(d).pmf(7)));
  assert.equal(d.times(1), d);
  assert.throws(() => d.times(0), RangeError);
  assert.throws(() => d.times(1001), RangeError);
});

test('map transforms outcomes and merges collisions', () => {
  const d = D.dice(1, 6).map((x) => x.num % 3n);
  assert.deepEqual(d.entries().map(([v, p]) => [S(v), S(p)]), [['0', '1/3'], ['1', '1/3'], ['2', '1/3']]);
  assert.equal(S(D.dice(2, 6).map((x) => x.sub(7).abs()).pmf(0)), '1/6');
  assert.throws(() => d.map('x'), TypeError);
});

// -------------------------------------------------------------------- parsing

test('Distribution.parse understands the text forms', () => {
  assert.equal(S(D.parse('2d6').mean()), '7');
  assert.equal(S(D.parse('d20').mean()), '21/2');
  assert.equal(S(D.parse(' 3D4 ').mean()), '15/2');
  assert.equal(S(D.parse('binomial 10 1/2').pmf(5)), '63/256');
  assert.equal(S(D.parse('hyper 52 13 5').pmf(0)), '2109/9520');
  assert.equal(S(D.parse('hypergeometric 52 13 5').size), '6');
  assert.equal(S(D.parse('bernoulli 0.25').mean()), '1/4');
  assert.equal(S(D.parse('uniform 1, 2, 3').mean()), '2');
  assert.equal(S(D.parse('dice 2 6').mean()), '7');
});

test('Distribution.parse rejects bad specifications', () => {
  assert.throws(() => D.parse('lottery'), { name: 'SyntaxError', message: /Unknown distribution "lottery"/ });
  assert.throws(() => D.parse('binomial 10'), { name: 'SyntaxError', message: 'usage: binomial <n> <p>' });
  assert.throws(() => D.parse('hyper 1 2'), SyntaxError);
  assert.throws(() => D.parse('uniform'), SyntaxError);
  assert.throws(() => D.parse('binomial 10 2'), RangeError);
  assert.throws(() => D.parse('uniform a,b'), SyntaxError);
  assert.throws(() => D.parse(6), TypeError);
});

// ----------------------------------------------------------------------- REPL

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (...input) => {
  const r = spawnSync(process.execPath, [REPL], { input: `${input.join('\n')}\n`, encoding: 'utf8', timeout: 10_000 });
  return { code: r.status, out: r.stdout.split('\n').filter(Boolean), err: r.stderr.split('\n').filter(Boolean) };
};

test('REPL :prob prints probabilities, tables and moments', () => {
  const { code, out, err } = runRepl(':prob 2d6 at 7', ':prob binomial 4 1/2', ':prob table d4', ':prob hyper 52 13 5 at 0');
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    'P(X = 7) = 1/6',
    'P(X <= 7) = 7/12',
    'P(X >= 7) = 7/12',
    'mean = 7, variance = 35/6',
    'mean = 2, variance = 1',
    '1: 1/4',
    '2: 1/4',
    '3: 1/4',
    '4: 1/4',
    'P(X = 0) = 2109/9520',
    'P(X <= 0) = 2109/9520',
    'P(X >= 0) = 1',
    'mean = 5/4, variance = 235/272',
  ]);
});

test('REPL :prob reports usage problems and math errors', () => {
  const { code, out, err } = runRepl(':prob', ':prob foo', ':prob binomial 10 2', ':prob binomial 10', ':prob 2d6 at x', ':prob dice 1000 100');
  assert.equal(code, 0);
  assert.deepEqual(out, []);
  assert.equal(err.length, 6);
  assert.match(err[0], /usage: :prob \[table\]/);
  assert.match(err[1], /Unknown distribution "foo"/);
  assert.match(err[2], /p must be between 0 and 1/);
  assert.match(err[3], /usage: binomial <n> <p>/);
  assert.match(err[4], /^error:/);
  assert.match(err[5], /too large to compute/);
});

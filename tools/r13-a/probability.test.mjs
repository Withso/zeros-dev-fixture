import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Distribution, binomialCdf, binomialPmf, geometricCdf, geometricPmf, hypergeometricPmf, normalCdf, normalPdf, normalQuantile, Fraction,
} from './calc.mjs';
import { MAX_TRIALS } from './probability.mjs';

const str = (f) => f.toString();
const F = (text) => Fraction.parse(text);
const close = (actual, expected, eps = 1e-12) => assert.ok(Math.abs(actual - expected) <= eps, `${actual} is not within ${eps} of ${expected}`);
const closeRel = (actual, expected, eps = 1e-10) => assert.ok(Math.abs(actual - expected) <= eps * Math.abs(expected), `${actual} vs ${expected}`);

test('binomialPmf gives exact probabilities', () => {
  assert.equal(str(binomialPmf(10, 3, '1/2')), '15/128');
  assert.equal(str(binomialPmf(4, 2, '1/3')), '8/27');
  assert.equal(str(binomialPmf(5, 0, 0.1)), '59049/100000');
  assert.equal(str(binomialPmf(3, 5, '1/2')), '0');
  assert.equal(str(binomialPmf(0, 0, '1/2')), '1');
});

test('binomialPmf at the extreme probabilities', () => {
  assert.equal(str(binomialPmf(5, 5, 1)), '1');
  assert.equal(str(binomialPmf(5, 4, 1)), '0');
  assert.equal(str(binomialPmf(5, 0, 0)), '1');
  assert.equal(str(binomialPmf(5, 1, 0)), '0');
});

test('the binomial pmf sums to exactly 1 and the cdf is its running sum', () => {
  for (const [n, p] of [[10, '1/2'], [7, '1/3'], [12, '0.25'], [1, '2/5']]) {
    let total = F('0');
    for (let k = 0; k <= n; k++) {
      total = total.add(binomialPmf(n, k, p));
      assert.equal(binomialCdf(n, k, p).equals(total), true);
    }
    assert.equal(str(total), '1');
  }
});

test('binomialCdf below 0 and above n', () => {
  assert.equal(str(binomialCdf(10, 3, '1/2')), '11/64');
  assert.equal(str(binomialCdf(10, -1, '1/2')), '0');
  assert.equal(str(binomialCdf(10, 99, '1/2')), '1');
});

test('binomial functions validate their arguments', () => {
  assert.throws(() => binomialPmf(-1, 0, '1/2'), RangeError);
  assert.throws(() => binomialPmf(2.5, 0, '1/2'), RangeError);
  assert.throws(() => binomialPmf(MAX_TRIALS + 1, 0, '1/2'), RangeError);
  assert.throws(() => binomialPmf(5, -1, '1/2'), RangeError);
  assert.throws(() => binomialPmf(5, 1, '3/2'), /between 0 and 1/);
  assert.throws(() => binomialPmf(5, 1, -0.1), RangeError);
  assert.throws(() => binomialCdf(5, 1.5, '1/2'), RangeError);
});

test('hypergeometricPmf: cards, lotteries and impossible draws', () => {
  assert.equal(str(hypergeometricPmf(52, 4, 5, 2)), '2162/54145');
  assert.equal(str(hypergeometricPmf(10, 4, 3, 3)), '1/30');
  assert.equal(str(hypergeometricPmf(10, 4, 3, 4)), '0');
  assert.equal(str(hypergeometricPmf(10, 8, 5, 2)), '0');
  let total = F('0');
  for (let k = 0; k <= 5; k++) total = total.add(hypergeometricPmf(20, 7, 5, k));
  assert.equal(str(total), '1');
  assert.throws(() => hypergeometricPmf(10, 11, 3, 1), RangeError);
  assert.throws(() => hypergeometricPmf(10, 4, 11, 1), RangeError);
});

test('geometric pmf and cdf', () => {
  assert.equal(str(geometricPmf(1, '1/6')), '1/6');
  assert.equal(str(geometricPmf(3, '1/6')), '25/216');
  assert.equal(str(geometricCdf(3, '1/6')), '91/216');
  assert.equal(str(geometricPmf(0, '1/6')), '0');
  assert.equal(str(geometricCdf(0, '1/6')), '0');
  assert.equal(str(geometricPmf(4, 1)), '0');
  assert.equal(str(geometricCdf(1, 1)), '1');
  let sum = F('0');
  for (let k = 1; k <= 6; k++) sum = sum.add(geometricPmf(k, '1/4'));
  assert.equal(sum.equals(geometricCdf(6, '1/4')), true);
});

test('Distribution constructor merges, sorts and validates', () => {
  const d = new Distribution([[2, '1/4'], [1, '1/4'], [2, '1/4'], [3, 0], [0, '1/4']]);
  assert.equal(d.toString(), '0: 1/4, 1: 1/4, 2: 1/2');
  assert.deepEqual(d.support.map(str), ['0', '1', '2']);
  assert.throws(() => new Distribution([[1, '1/2']]), /sum to 1, got 1\/2/);
  assert.throws(() => new Distribution([[1, '3/2'], [2, '-1/2']]), /must not be negative/);
  assert.throws(() => new Distribution('x'), TypeError);
  assert.throws(() => new Distribution([[1]]), TypeError);
  assert.throws(() => { d.outcomes.push([]); }, TypeError);
});

test('pmf, cdf and quantile of a die', () => {
  const die = Distribution.die(6);
  assert.equal(str(die.pmf(4)), '1/6');
  assert.equal(str(die.pmf(7)), '0');
  assert.equal(str(die.pmf('3')), '1/6');
  assert.equal(str(die.cdf(3)), '1/2');
  assert.equal(str(die.cdf(0)), '0');
  assert.equal(str(die.cdf(10)), '1');
  assert.equal(str(die.cdf('7/2')), '1/2');
  assert.equal(str(die.quantile('1/2')), '3');
  assert.equal(str(die.quantile(1)), '6');
  assert.equal(str(die.quantile('1/100')), '1');
  assert.throws(() => die.quantile(0), RangeError);
  assert.throws(() => die.quantile(2), RangeError);
});

test('mean, variance and stddev are exact where possible', () => {
  const die = Distribution.die(6);
  assert.equal(str(die.mean()), '7/2');
  assert.equal(str(die.variance()), '35/12');
  close(die.stddev(), Math.sqrt(35 / 12));
  const bern = Distribution.bernoulli('1/3');
  assert.equal(str(bern.mean()), '1/3');
  assert.equal(str(bern.variance()), '2/9');
});

test('expectation of a function of X', () => {
  const die = Distribution.die(6);
  assert.equal(str(die.expectation((x) => x.mul(x))), '91/6');
  assert.equal(str(die.expectation(() => 5)), '5');
  assert.equal(str(die.expectation((x) => (x.compare(3) > 0 ? 1 : 0))), '1/2');
  assert.throws(() => die.expectation('x'), TypeError);
});

test('Distribution.binomial matches the closed-form mean n*p and variance n*p*(1-p)', () => {
  for (const [n, p] of [[6, '1/2'], [9, '1/3'], [5, '3/10']]) {
    const d = Distribution.binomial(n, p);
    const q = F(p);
    assert.equal(d.mean().equals(q.mul(n)), true);
    assert.equal(d.variance().equals(q.mul(F('1').sub(q)).mul(n)), true);
    assert.equal(d.pmf(2).equals(binomialPmf(n, 2, p)), true);
  }
});

test('convolution gives the exact distribution of a sum of dice', () => {
  const two = Distribution.die(6).convolve(Distribution.die(6));
  assert.equal(str(two.pmf(7)), '1/6');
  assert.equal(str(two.pmf(2)), '1/36');
  assert.equal(str(two.pmf(12)), '1/36');
  assert.equal(str(two.mean()), '7');
  assert.equal(str(two.variance()), '35/6');
  assert.deepEqual(two.support.map(str), ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
  assert.throws(() => two.convolve([]), TypeError);
});

test('repeat: the sum of n copies adds means and variances; bernoulli copies are binomial', () => {
  const four = Distribution.die(6).repeat(4);
  assert.equal(str(four.mean()), '14');
  assert.equal(str(four.variance()), '35/3');
  assert.equal(str(four.pmf(4)), '1/1296');
  const asBinomial = Distribution.bernoulli('1/3').repeat(6);
  assert.equal(asBinomial.toString(), Distribution.binomial(6, '1/3').toString());
  assert.throws(() => Distribution.die(6).repeat(0), RangeError);
});

test('uniform and die constructors validate', () => {
  assert.equal(str(Distribution.uniform([10, 20, 30, 40]).mean()), '25');
  assert.equal(str(Distribution.uniform(['1/2', '1/2', 2]).pmf('1/2')), '2/3');
  assert.throws(() => Distribution.uniform([]), TypeError);
  assert.throws(() => Distribution.die(0), RangeError);
  assert.throws(() => Distribution.die(2.5), RangeError);
  assert.throws(() => Distribution.bernoulli(2), RangeError);
});

test('sample maps a uniform number in [0, 1) to an outcome', () => {
  const die = Distribution.die(6);
  assert.equal(die.sample(0), 1);
  assert.equal(die.sample(0.16), 1);
  assert.equal(die.sample(0.17), 2);
  assert.equal(die.sample(0.5), 4);
  assert.equal(die.sample(0.999999), 6);
  assert.throws(() => die.sample(1), RangeError);
  assert.throws(() => die.sample(-0.1), RangeError);
  assert.throws(() => die.sample('0.5'), RangeError);
});

test('normalCdf matches known values, including the far tails', () => {
  assert.equal(normalCdf(0), 0.5);
  close(normalCdf(1), 0.8413447460685429);
  close(normalCdf(-1), 0.15865525393145707);
  close(normalCdf(1.96), 0.9750021048517795);
  close(normalCdf(3), 0.9986501019683699);
  closeRel(normalCdf(-8), 6.220960574271785e-16);
  closeRel(normalCdf(-5), 2.866515718791939e-7);
  assert.equal(normalCdf(40), 1);
  assert.equal(normalCdf(-40), 0);
});

test('normalCdf is continuous across the series/tail switch and symmetric', () => {
  const x = 2.5 * Math.SQRT2;
  close(normalCdf(x - 1e-9), normalCdf(x + 1e-9), 1e-9);
  for (const t of [0.3, 1.1, 2.7, 4.2]) close(normalCdf(t) + normalCdf(-t), 1, 1e-15);
});

test('normalCdf and normalPdf honor mu and sigma', () => {
  close(normalCdf(12, 10, 2), normalCdf(1));
  close(normalPdf(0), 0.3989422804014327);
  close(normalPdf(14, 10, 4), normalPdf(1) / 4);
  assert.equal(normalPdf(2), normalPdf(-2));
});

test('normalQuantile inverts normalCdf', () => {
  close(normalQuantile(0.5), 0, 1e-12);
  close(normalQuantile(0.975), 1.959963984540054, 1e-9);
  close(normalQuantile(0.8413447460685429), 1, 1e-9);
  close(normalQuantile(0.975, 100, 15), 100 + 15 * 1.959963984540054, 1e-7);
  for (const p of [0.001, 0.2, 0.5, 0.9, 0.999]) closeRel(normalCdf(normalQuantile(p)), p, 1e-9);
});

test('normal functions validate their arguments', () => {
  assert.throws(() => normalCdf('1'), TypeError);
  assert.throws(() => normalCdf(NaN), TypeError);
  assert.throws(() => normalCdf(1, 0, 0), RangeError);
  assert.throws(() => normalPdf(1, 0, -1), RangeError);
  assert.throws(() => normalPdf(1, 0, Infinity), RangeError);
  assert.throws(() => normalQuantile(0), RangeError);
  assert.throws(() => normalQuantile(1), RangeError);
  assert.throws(() => normalQuantile(0.5, 0, 0), RangeError);
});

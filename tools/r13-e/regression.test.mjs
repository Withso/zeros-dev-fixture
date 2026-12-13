import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  covariance,
  correlation,
  linearRegression,
  polyFit,
  rSquared,
  polyEvaluate,
  polyRoots,
  CalcError,
  RegressionError,
} from './calc.mjs';
import { mean, variance } from './stats.mjs';

const REPL = fileURLToPath(new URL('./repl.mjs', import.meta.url));
const runRepl = (input, args = []) => {
  const r = spawnSync(process.execPath, [REPL, ...args], { input, encoding: 'utf8', timeout: 20_000 });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not within ${tolerance} of ${b}`);
const nearList = (actual, expected, tolerance) => {
  assert.equal(actual.length, expected.length, JSON.stringify(actual));
  actual.forEach((x, i) => near(x, expected[i], tolerance));
};
const X = [1, 2, 3, 4, 5];

test('covariance is the population covariance unless sample is set', () => {
  assert.equal(covariance(X, X), 2);
  assert.equal(covariance(X, X, { sample: true }), 2.5);
  assert.equal(covariance(X, [2, 4, 6, 8, 10]), 4);
  assert.equal(covariance(X, [5, 4, 3, 2, 1]), -2);
  assert.equal(covariance(X, [7, 7, 7, 7, 7]), 0);
  assert.equal(covariance([3], [9]), 0);
  assert.throws(() => covariance([3], [9], { sample: true }), /need at least 2 points, got 1/);
});

test('covariance of a series with itself is its variance, and it is symmetric', () => {
  const data = [2.5, -1, 4, 4, 0.5, 9];
  const other = [1, 3, -2, 8, 5, 5];
  near(covariance(data, data), variance(data));
  near(covariance(data, data, { sample: true }), variance(data, { sample: true }));
  near(covariance(data, other), covariance(other, data));
});

test('correlation of perfectly linear data is +1 or -1', () => {
  assert.equal(correlation(X, [2, 4, 6, 8, 10]), 1);
  assert.equal(correlation(X, [5, 4, 3, 2, 1]), -1);
  assert.equal(correlation(X, [10, 20, 30, 40, 50]), 1);
  near(correlation([1, 2, 3], [-3, -2, -1]), 1);
});

test('correlation of noisy data lies strictly inside (-1, 1)', () => {
  near(correlation(X, [1, 3, 2, 5, 4]), 0.8);
  near(correlation(X, [2, 1, 4, 3, 5]), 0.8);
  near(correlation([1, 2, 3, 4], [1, 4, 9, 16]), 0.9843740386976972);
  assert.equal(correlation([-1, 0, 1], [1, 0, 1]), 0);
});

test('correlation is symmetric and ignores shifting and positive scaling', () => {
  const x = [1, 4, 2, 8, 5];
  const y = [3, 1, 4, 1, 5];
  near(correlation(x, y), correlation(y, x));
  near(correlation(x, y), correlation(x.map((v) => 3 * v + 100), y.map((v) => v / 7 - 2)));
  near(correlation(x, y), -correlation(x, y.map((v) => -v)));
});

test('correlation needs variation in both series', () => {
  assert.throws(() => correlation([1, 1], [1, 2]), (err) => err instanceof RegressionError && err instanceof CalcError && err.message === 'cannot correlate: the x values are all equal');
  assert.throws(() => correlation([1, 2], [5, 5]), /the y values are all equal/);
  assert.throws(() => correlation([1], [1]), /need at least 2 points/);
});

test('linearRegression recovers an exact line', () => {
  assert.deepEqual(linearRegression(X, [3, 5, 7, 9, 11]), { slope: 2, intercept: 1, r2: 1 });
  const line = linearRegression([0, 10], [-4, 16]);
  assert.deepEqual(line, { slope: 2, intercept: -4, r2: 1 });
  near(linearRegression([-2, -1, 0, 1], [8, 6, 4, 2]).slope, -2);
  assert.deepEqual(linearRegression([1, 2, 3], [5, 5, 5]), { slope: 0, intercept: 5, r2: 1 });
});

test('linearRegression on noisy data matches the normal equations', () => {
  const { slope, intercept, r2 } = linearRegression(X, [2.1, 3.9, 6.2, 7.8, 10.1]);
  near(slope, 1.99);
  near(intercept, 0.05);
  near(r2, 0.9973053289009771);
  near(r2, correlation(X, [2.1, 3.9, 6.2, 7.8, 10.1]) ** 2);
  const ys = [2.1, 3.9, 6.2, 7.8, 10.1];
  near(slope, covariance(X, ys) / variance(X));
  near(mean(ys), intercept + slope * mean(X)); // the line passes through the centroid
});

test('linearRegression refuses data it cannot fit', () => {
  assert.throws(() => linearRegression([2, 2, 2], [1, 2, 3]), /cannot fit a line: the x values are all equal/);
  assert.throws(() => linearRegression([1], [1]), /need at least 2 points, got 1/);
  assert.throws(() => linearRegression([1, 2], [1]), (err) => err instanceof RegressionError && err.message === 'xs has 2 values but ys has 1');
});

test('polyFit recovers exact polynomials of several degrees', () => {
  nearList(polyFit(X, [3, 5, 7, 9, 11], 1).coefficients, [1, 2], 1e-12);
  nearList(polyFit(X, X.map((x) => x * x - 2 * x + 1), 2).coefficients, [1, -2, 1], 1e-10);
  nearList(polyFit(X, X.map((x) => x ** 3 - 6 * x + 2), 3).coefficients, [2, -6, 0, 1], 1e-10);
  const t = [-3, -2, -1, 0, 1, 2, 3, 4];
  nearList(polyFit(t, t.map((x) => 0.5 * x ** 4 - x + 3), 4).coefficients, [3, -1, 0, 0, 0.5], 1e-9);
  assert.equal(polyFit(X, X.map((x) => x * x), 2).r2, 1);
});

test('polyFit defaults to degree 1 and does not guess which tiny coefficients are noise', () => {
  assert.equal(polyFit(X, [3, 5, 7, 9, 11]).coefficients.length, 2);
  const constant = polyFit(X, [4, 4, 4, 4, 4], 3).coefficients;
  assert.ok(constant.length <= 4);
  nearList(constant.concat([0, 0, 0]).slice(0, 4), [4, 0, 0, 0], 1e-9);
  assert.ok(polyFit(X, X, 2).coefficients.every((c) => Number.isFinite(c)));
});

test('polyFit degree 0 is the mean, and degree 1 agrees with linearRegression', () => {
  near(polyFit(X, [1, 2, 4, 8, 16], 0).coefficients[0], mean([1, 2, 4, 8, 16]));
  const ys = [2.1, 3.9, 6.2, 7.8, 10.1];
  const fit = polyFit(X, ys, 1);
  const line = linearRegression(X, ys);
  nearList(fit.coefficients, [line.intercept, line.slope], 1e-12);
  near(fit.r2, line.r2);
});

test('polyFit with exactly degree + 1 points interpolates them', () => {
  const xs = [-1, 0.5, 2, 7];
  const ys = [4, -3, 10, 0.25];
  const { coefficients, r2 } = polyFit(xs, ys, 3);
  xs.forEach((x, i) => near(polyEvaluate(coefficients, x), ys[i], 1e-8));
  near(r2, 1);
});

test('polyFit minimises the squared error', () => {
  const xs = [0, 1, 2, 3, 4, 5];
  const ys = [1, 3, 2, 5, 4, 7];
  const best = polyFit(xs, ys, 2).coefficients;
  const sse = (c) => xs.reduce((sum, x, i) => sum + (ys[i] - polyEvaluate(c, x)) ** 2, 0);
  for (let i = 0; i < best.length; i++) {
    for (const delta of [-0.01, 0.01]) {
      const nudged = best.slice();
      nudged[i] += delta;
      assert.ok(sse(nudged) > sse(best), `coefficient ${i} nudged by ${delta}`);
    }
  }
  assert.ok(polyFit(xs, ys, 3).r2 >= polyFit(xs, ys, 2).r2 - 1e-12); // more freedom never fits worse
});

test('polyFit stays accurate for large or offset x values', () => {
  const xs = [1000, 1001, 1002, 1003, 1004];
  const ys = xs.map((x) => (x - 1002) ** 2 + 1);
  const { coefficients, r2 } = polyFit(xs, ys, 2);
  near(r2, 1);
  xs.forEach((x, i) => near(polyEvaluate(coefficients, x), ys[i], 1e-9));
  const years = [1990, 1995, 2000, 2005, 2010];
  const line = polyFit(years, years.map((y) => 3 * (y - 1990) + 7), 1);
  nearList(line.coefficients, [7 - 3 * 1990, 3], 1e-9);
});

test('polyFit results feed polyRoots', () => {
  const { coefficients } = polyFit(X, X.map((x) => (x - 2) * (x - 7) / 2), 2);
  nearList(polyRoots(coefficients).map((z) => z.re), [2, 7], 1e-7);
});

test('polyFit validates the degree and the number of distinct x values', () => {
  assert.throws(() => polyFit(X, X, 11), /degree must be between 0 and 10, got 11/);
  assert.throws(() => polyFit(X, X, -1), RegressionError);
  assert.throws(() => polyFit(X, X, 1.5), TypeError);
  assert.throws(() => polyFit([1, 2], [1, 2], 2), (err) => err instanceof RegressionError && err.message === 'a degree 2 fit needs at least 3 different x values, got 2');
  assert.throws(() => polyFit([1, 1, 1, 2], [1, 2, 3, 4], 2), /at least 3 different x values, got 2/);
  assert.throws(() => polyFit([1, 2, 3], [1, 2], 1), /xs has 3 values but ys has 2/);
  assert.doesNotThrow(() => polyFit([5, 5, 5], [1, 2, 3], 0));
});

test('rSquared compares a polynomial to the mean', () => {
  assert.equal(rSquared(X, [3, 5, 7, 9, 11], [1, 2]), 1);
  assert.equal(rSquared(X, [1, 2, 3, 4, 5], [3]), 0); // the mean
  assert.ok(rSquared(X, [1, 2, 3, 4, 5], [100]) < 0); // worse than the mean
  assert.equal(rSquared([1, 2], [4, 4], [4]), 1);
  assert.equal(rSquared([1, 2], [4, 4], [5]), 0);
  near(rSquared(X, [2.1, 3.9, 6.2, 7.8, 10.1], [0.05, 1.99]), 0.9973053289009771);
});

test('arguments must be arrays of finite numbers', () => {
  for (const bad of [null, 5, 'abc', {}, [1, '2'], [1, NaN], [1, Infinity], [1, null]]) {
    assert.throws(() => covariance(bad, [1, 2]), TypeError, JSON.stringify(bad));
    assert.throws(() => correlation([1, 2], bad), TypeError, JSON.stringify(bad));
    assert.throws(() => linearRegression(bad, [1, 2]), TypeError, JSON.stringify(bad));
    assert.throws(() => polyFit([1, 2], bad), TypeError, JSON.stringify(bad));
  }
  assert.throws(() => rSquared(X, X, 'x'), TypeError);
});

test('inputs are never modified', () => {
  const xs = [3, 1, 2];
  const ys = [9, 1, 4];
  const snapshot = JSON.stringify([xs, ys]);
  covariance(xs, ys);
  correlation(xs, ys);
  linearRegression(xs, ys);
  polyFit(xs, ys, 2);
  rSquared(xs, ys, [0, 0, 1]);
  assert.equal(JSON.stringify([xs, ys]), snapshot);
});

test('repl :fit prints the polynomial and R^2', () => {
  const { stdout, stderr, code } = runRepl(
    ':fit 1, 2, 3, 4, 5 ; 3, 5, 7, 9, 11\n:fit 1, 2, 3, 4, 5 ; 1, 4, 9, 16, 25 degree 2\n:fit 1, 2, 3, 4, 5 ; 2.1, 3.9, 6.2, 7.8, 10.1\n',
  );
  assert.equal(stdout, 'y = 2 * x + 1\nR^2 = 1\ny = x ^ 2\nR^2 = 1\ny = 1.99 * x + 0.05\nR^2 = 0.997305328901\n');
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('repl :fit and :corr accept expressions and assigned variables', () => {
  const { stdout, stderr } = runRepl('k = 2\n:fit 1, 2, 3 ; k, 2*k, 3*k\n:fit 1, min(2, 5), 3 ; 1, 2, 3\n:corr 1, 2, 3, 4, 5 ; 1, 3, 2, 5, 4\n:corr 1, 2, 3 ; 3, 2, 1\n');
  assert.equal(stdout, 'k = 2\ny = 2 * x\nR^2 = 1\ny = x\nR^2 = 1\n0.8\n-1\n');
  assert.equal(stderr, '');
  assert.equal(runRepl('k = 2\n:corr 1, 2, 3 ; k, 2*k, 3*k\n', ['--exact']).stdout, 'k = 2\n1\n');
});

test('repl :fit prints tiny noise coefficients as zero', () => {
  const { stdout } = runRepl(':fit 1, 2, 3, 4, 5 ; 3, 5, 7, 9, 11 degree 3\n');
  assert.equal(stdout, 'y = 2 * x + 1\nR^2 = 1\n');
});

test('repl regression commands report errors on stderr and keep going', () => {
  const { stdout, stderr } = runRepl(
    ':fit\n:fit 1, 2\n:fit 1, 2 ; 1\n:fit 1, 1 ; 1, 2\n:corr 1, 1 ; 1, 2\n:fit 1, 2 ; 3, 4 degree 20\n:fit 1, , 2 ; 1, 2, 3\n:fit 1, 2 ; 1, y\n1 + 1\n',
  );
  assert.equal(stdout, '2\n');
  assert.deepEqual(stderr.trim().split('\n'), [
    'error: usage: :fit <x values> ; <y values> [degree <n>]',
    'error: expected "<x values> ; <y values>", for example "1, 2, 3 ; 2, 4, 6"',
    'error: xs has 2 values but ys has 1',
    'error: a degree 1 fit needs at least 2 different x values, got 1',
    'error: cannot correlate: the x values are all equal',
    'error: degree must be between 0 and 10, got 20',
    'error: empty value in a list of numbers',
    "error: undefined variable 'y'",
  ]);
});

test('repl :help mentions the regression commands', () => {
  const help = runRepl(':help\n').stdout;
  assert.ok(help.includes(':fit XS ; YS [degree N]'));
  assert.ok(help.includes(':corr XS ; YS'));
});

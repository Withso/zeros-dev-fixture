import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { correlation, covariance, linearRegression, mean, stddev, variance, zScores } from './stats.mjs';

function close(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} is not within ${tolerance} of ${expected}`);
}

function makeRandom(seed) {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}

// Random data with at least two distinct values in each array.
function randomPair(rnd, n = 2 + rnd(8)) {
  const make = () => Array.from({ length: n }, (_, i) => (i < 2 ? i * 3 : rnd(41) - 20) + rnd(100) / 100);
  return [make(), make()];
}

const PAIRED = { covariance, correlation, linearRegression };

describe('covariance', () => {
  test('population covariance of known data', () => {
    assert.equal(covariance([1, 2, 3, 4], [2, 4, 6, 9]), 2.875);
    assert.equal(covariance([1, 2, 3], [3, 2, 1]), -2 / 3);
    assert.equal(covariance([5], [7]), 0);
    assert.equal(covariance([1, 2, 3], [4, 4, 4]), 0);
  });

  test('sample covariance divides by n - 1', () => {
    close(covariance([1, 2, 3, 4], [2, 4, 6, 9], { sample: true }), 11.5 / 3);
    assert.throws(() => covariance([1], [2], { sample: true }), TypeError);
  });

  test('covariance of an array with itself is its variance, with either option', () => {
    const data = [2, 4, 4, 4, 5, 5, 7, 9];
    close(covariance(data, data), variance(data));
    close(covariance(data, data, { sample: true }), variance(data, { sample: true }));
  });
});

describe('correlation', () => {
  test('perfect, inverse and partial correlation', () => {
    assert.equal(correlation([1, 2, 3], [2, 4, 6]), 1);
    assert.equal(correlation([1, 2, 3], [6, 4, 2]), -1);
    close(correlation([1, 2, 3, 4, 5], [2, 1, 4, 3, 5]), 0.8);
    assert.equal(correlation([1, 2, 3, 4], [1, 0, 0, 1]), 0);
  });

  test('constant data has no correlation: a RangeError', () => {
    assert.throws(() => correlation([1, 1, 1], [1, 2, 3]), RangeError);
    assert.throws(() => correlation([1, 2, 3], [4, 4, 4]), /undefined/);
    assert.throws(() => correlation([5], [5]), RangeError);
  });

  test('it is symmetric, between -1 and 1, and the sign of a linear relation', () => {
    const rnd = makeRandom(7);
    for (let i = 0; i < 300; i++) {
      const [xs, ys] = randomPair(rnd);
      const r = correlation(xs, ys);
      assert.ok(r >= -1 && r <= 1);
      close(r, correlation(ys, xs), 1e-12);
      const a = rnd(2) ? 2.5 : -0.75;
      close(correlation(xs, xs.map((x) => a * x + 3)), Math.sign(a), 1e-12);
    }
  });

  test('it ignores translating and positively scaling either variable', () => {
    const rnd = makeRandom(8);
    for (let i = 0; i < 200; i++) {
      const [xs, ys] = randomPair(rnd);
      close(correlation(xs.map((x) => 4 * x + 100), ys.map((y) => y / 8 - 3)), correlation(xs, ys), 1e-9);
      close(correlation(xs.map((x) => -x), ys), -correlation(xs, ys), 1e-9);
    }
  });

  test('a perfect line gives exactly 1 or -1, never a hair outside', () => {
    const rnd = makeRandom(9);
    for (let i = 0; i < 300; i++) {
      const xs = Array.from({ length: 2 + rnd(10) }, () => rnd(1000) / 7);
      if (new Set(xs).size < 2) continue;
      assert.ok(Math.abs(correlation(xs, xs.map((x) => 0.1 * x + 0.3))) <= 1);
      assert.ok(correlation(xs, xs.map((x) => 0.1 * x + 0.3)) > 0.999999999);
    }
  });
});

describe('linearRegression', () => {
  test('recovers an exact line', () => {
    assert.deepEqual(linearRegression([1, 2, 3, 4], [3, 5, 7, 9]), { slope: 2, intercept: 1, r2: 1 });
    assert.deepEqual(linearRegression([0, 10], [5, -5]), { slope: -1, intercept: 5, r2: 1 });
    assert.deepEqual(linearRegression([-1, 0, 1], [1, 1, 1]), { slope: 0, intercept: 1, r2: 1 });
  });

  test('fits noisy data by least squares', () => {
    const { slope, intercept, r2 } = linearRegression([1, 2, 3, 4, 5], [2.2, 4.1, 5.9, 8.2, 9.8]);
    close(slope, 19.3 / 10); // sxy / sxx
    close(intercept, 6.04 - 1.93 * 3);
    close(r2, 19.3 ** 2 / (10 * 37.332));
    const flat = linearRegression([1, 2, 3, 4], [1, 3, 2, 4]);
    close(flat.slope, 0.8);
    close(flat.intercept, 0.5);
    close(flat.r2, 0.64);
  });

  test('two points define the line; one point does not', () => {
    assert.deepEqual(linearRegression([1, 3], [2, 8]), { slope: 3, intercept: -1, r2: 1 });
    assert.throws(() => linearRegression([4], [4]), RangeError);
    assert.throws(() => linearRegression([2, 2, 2], [1, 2, 3]), /all values of xs are equal/);
  });

  test('slope = covariance / variance, and r2 = correlation squared', () => {
    const rnd = makeRandom(10);
    for (let i = 0; i < 300; i++) {
      const [xs, ys] = randomPair(rnd);
      const fit = linearRegression(xs, ys);
      close(fit.slope, covariance(xs, ys) / variance(xs), 1e-9);
      close(fit.intercept, mean(ys) - fit.slope * mean(xs), 1e-9);
      if (stddev(ys) > 0) close(fit.r2, correlation(xs, ys) ** 2, 1e-9);
      assert.ok(fit.r2 >= 0 && fit.r2 <= 1);
    }
  });

  test('the residuals sum to 0 and are uncorrelated with x (normal equations)', () => {
    const rnd = makeRandom(11);
    for (let i = 0; i < 300; i++) {
      const [xs, ys] = randomPair(rnd);
      const { slope, intercept } = linearRegression(xs, ys);
      const residuals = ys.map((y, k) => y - (slope * xs[k] + intercept));
      close(residuals.reduce((a, b) => a + b, 0), 0, 1e-8);
      close(residuals.reduce((sum, r, k) => sum + r * xs[k], 0), 0, 1e-7);
    }
  });

  test('the line minimises squared error: nudging slope or intercept never helps', () => {
    const rnd = makeRandom(12);
    const sse = (xs, ys, m, b) => ys.reduce((sum, y, k) => sum + (y - (m * xs[k] + b)) ** 2, 0);
    for (let i = 0; i < 100; i++) {
      const [xs, ys] = randomPair(rnd);
      const { slope, intercept } = linearRegression(xs, ys);
      const best = sse(xs, ys, slope, intercept);
      for (const [dm, db] of [[0.01, 0], [-0.01, 0], [0, 0.01], [0, -0.01], [0.01, -0.01]]) {
        assert.ok(sse(xs, ys, slope + dm, intercept + db) >= best - 1e-9);
      }
    }
  });

  test('the order of the points does not matter', () => {
    const rnd = makeRandom(13);
    for (let i = 0; i < 100; i++) {
      const [xs, ys] = randomPair(rnd);
      const order = xs.map((_, k) => k).sort(() => rnd(3) - 1);
      const a = linearRegression(xs, ys);
      const b = linearRegression(order.map((k) => xs[k]), order.map((k) => ys[k]));
      for (const key of ['slope', 'intercept', 'r2']) close(a[key], b[key], 1e-9);
    }
  });
});

describe('zScores', () => {
  test('known values', () => {
    assert.deepEqual(zScores([2, 4, 4, 4, 5, 5, 7, 9]), [-1.5, -0.5, -0.5, -0.5, 0, 0, 1, 2]);
    close(zScores([1, 2, 3], { sample: true })[0], -1);
    assert.deepEqual(zScores([1, 3]), [-1, 1]);
  });

  test('they have mean 0 and standard deviation 1', () => {
    const rnd = makeRandom(14);
    for (let i = 0; i < 200; i++) {
      const [values] = randomPair(rnd);
      const z = zScores(values);
      close(mean(z), 0, 1e-9);
      close(stddev(z), 1, 1e-9);
      close(stddev(zScores(values, { sample: true }), { sample: true }), 1, 1e-9);
    }
  });

  test('constant data has no z-scores', () => {
    assert.throws(() => zScores([3, 3, 3]), RangeError);
    assert.throws(() => zScores([7]), /undefined/);
  });

  test('the input array is not modified and a new array is returned', () => {
    const values = [1, 2, 3];
    const z = zScores(values);
    assert.deepEqual(values, [1, 2, 3]);
    assert.notEqual(z, values);
  });
});

describe('input validation', () => {
  test('every paired function: TypeError for non-arrays, empty arrays and non-finite numbers', () => {
    for (const [name, fn] of Object.entries(PAIRED)) {
      for (const bad of ['12', null, undefined, 5, {}, [], [1, '2'], [1, NaN], [1, Infinity], [1, null], [1, undefined], [[1]]]) {
        assert.throws(() => fn(bad, [1, 2]), TypeError, `${name}(${JSON.stringify(bad)}, [1, 2])`);
        assert.throws(() => fn([1, 2], bad), TypeError, `${name}([1, 2], ${JSON.stringify(bad)})`);
      }
    }
  });

  test('arrays of different lengths are a RangeError naming both lengths', () => {
    for (const [name, fn] of Object.entries(PAIRED)) {
      assert.throws(() => fn([1, 2, 3], [1, 2]), (e) => e instanceof RangeError && /3 and 2/.test(e.message), name);
      assert.throws(() => fn([1, 2], [1, 2, 3]), (e) => e instanceof RangeError && /2 and 3/.test(e.message), name);
    }
  });

  test('zScores validates like the other single-array functions', () => {
    for (const bad of ['12', null, [], [1, 'a'], [NaN]]) assert.throws(() => zScores(bad), TypeError);
  });

  test('inputs are not modified', () => {
    const xs = [3, 1, 2];
    const ys = [9, 1, 4];
    covariance(xs, ys);
    correlation(xs, ys);
    linearRegression(xs, ys);
    assert.deepEqual([xs, ys], [[3, 1, 2], [9, 1, 4]]);
  });
});

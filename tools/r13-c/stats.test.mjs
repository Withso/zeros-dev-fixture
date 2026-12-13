import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mean, median, mode, variance, stddev, percentile, histogram } from './stats.mjs';

test('mean averages values', () => {
  assert.equal(mean([1, 2, 3, 4]), 2.5);
  assert.equal(mean([5]), 5);
  assert.equal(mean([-1, 1]), 0);
});

test('median of odd-length array is the middle value', () => {
  assert.equal(median([3, 1, 2]), 2);
});

test('median of even-length array averages the middle two', () => {
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('median does not mutate its input', () => {
  const input = [3, 1, 2];
  median(input);
  assert.deepEqual(input, [3, 1, 2]);
});

test('mode returns the single most frequent value', () => {
  assert.deepEqual(mode([1, 2, 2, 3]), [2]);
});

test('mode returns all tied values in ascending order', () => {
  assert.deepEqual(mode([3, 1, 3, 1, 2]), [1, 3]);
  assert.deepEqual(mode([1, 2, 3]), [1, 2, 3]);
});

test('empty arrays throw RangeError', () => {
  for (const fn of [mean, median, mode]) {
    assert.throws(() => fn([]), RangeError);
  }
});

test('non-arrays and non-numeric entries throw TypeError', () => {
  for (const fn of [mean, median, mode]) {
    assert.throws(() => fn('abc'), TypeError);
    assert.throws(() => fn([1, '2']), TypeError);
    assert.throws(() => fn([1, NaN]), TypeError);
  }
});

test('variance of a known data set', () => {
  assert.equal(variance([2, 4, 4, 4, 5, 5, 7, 9]), 4);
});

test('variance of identical values is zero', () => {
  assert.equal(variance([3, 3, 3]), 0);
});

test('variance of a single value is zero', () => {
  assert.equal(variance([7]), 0);
});

test('variance handles negative values and fractions', () => {
  assert.equal(variance([-1, 1]), 1);
  assert.equal(variance([0, 1]), 0.25);
});

test('variance validates its input', () => {
  assert.throws(() => variance([]), RangeError);
  assert.throws(() => variance([1, 'x']), TypeError);
  assert.throws(() => variance(null), TypeError);
});

test('stddev of a known data set', () => {
  assert.equal(stddev([2, 4, 4, 4, 5, 5, 7, 9]), 2);
});

test('stddev of identical values is zero', () => {
  assert.equal(stddev([5, 5, 5, 5]), 0);
});

test('stddev is the square root of variance', () => {
  const data = [1, 2, 3, 4, 10];
  assert.equal(stddev(data), Math.sqrt(variance(data)));
});

test('stddev of a non-integer result', () => {
  assert.ok(Math.abs(stddev([1, 2, 3]) - Math.sqrt(2 / 3)) < 1e-12);
});

test('stddev validates its input', () => {
  assert.throws(() => stddev([]), RangeError);
  assert.throws(() => stddev([NaN]), TypeError);
  assert.throws(() => stddev('abc'), TypeError);
});

test('percentile 0 and 100 return the minimum and maximum', () => {
  assert.equal(percentile([5, 1, 9, 3], 0), 1);
  assert.equal(percentile([5, 1, 9, 3], 100), 9);
});

test('percentile 50 matches the median', () => {
  assert.equal(percentile([3, 1, 2], 50), median([3, 1, 2]));
  assert.equal(percentile([4, 1, 3, 2], 50), median([4, 1, 3, 2]));
});

test('percentile interpolates between ranks', () => {
  assert.equal(percentile([10, 20, 30, 40], 25), 17.5);
  assert.equal(percentile([10, 20, 30, 40], 75), 32.5);
});

test('percentile of a single value is that value', () => {
  assert.equal(percentile([7], 0), 7);
  assert.equal(percentile([7], 42), 7);
  assert.equal(percentile([7], 100), 7);
});

test('percentile does not mutate its input', () => {
  const input = [3, 1, 2];
  percentile(input, 90);
  assert.deepEqual(input, [3, 1, 2]);
});

test('percentile validates its arguments', () => {
  assert.throws(() => percentile([], 50), RangeError);
  assert.throws(() => percentile([1, 'x'], 50), TypeError);
  assert.throws(() => percentile([1, 2], -1), RangeError);
  assert.throws(() => percentile([1, 2], 101), RangeError);
  assert.throws(() => percentile([1, 2], NaN), TypeError);
  assert.throws(() => percentile([1, 2], '50'), TypeError);
});

const ALL_FUNCTIONS = {
  mean,
  median,
  mode,
  variance,
  stddev,
  percentile: (values) => percentile(values, 50),
};

test('every function throws TypeError for non-array input', () => {
  const bad = [undefined, null, 5, 'abc', true, {}, { length: 1, 0: 1 }, new Set([1, 2]), () => [1]];
  for (const [name, fn] of Object.entries(ALL_FUNCTIONS)) {
    for (const value of bad) {
      assert.throws(() => fn(value), TypeError, `${name}(${String(value)})`);
    }
  }
});

test('every function throws TypeError for non-number entries', () => {
  const bad = ['1', null, undefined, true, 1n, {}, [1], NaN, Symbol('x')];
  for (const [name, fn] of Object.entries(ALL_FUNCTIONS)) {
    for (const entry of bad) {
      assert.throws(() => fn([1, entry, 3]), TypeError, `${name}([1, ${String(entry)}, 3])`);
    }
  }
});

test('every function throws TypeError for sparse arrays', () => {
  // eslint-disable-next-line no-sparse-arrays
  const sparse = [1, , 3];
  for (const [name, fn] of Object.entries(ALL_FUNCTIONS)) {
    assert.throws(() => fn(sparse), TypeError, name);
  }
});

test('non-numeric entries are rejected even when they are the only entry', () => {
  for (const [name, fn] of Object.entries(ALL_FUNCTIONS)) {
    assert.throws(() => fn(['5']), TypeError, name);
  }
});

test('percentile throws TypeError for a non-number p', () => {
  for (const p of [undefined, null, '50', true, 1n, [], {}, NaN]) {
    assert.throws(() => percentile([1, 2, 3], p), TypeError, String(p));
  }
});

test('type errors take precedence over empty-array RangeError', () => {
  for (const [name, fn] of Object.entries(ALL_FUNCTIONS)) {
    assert.throws(() => fn(null), TypeError, name);
    assert.throws(() => fn([]), RangeError, name);
  }
});

test('valid numeric arrays, including Infinity and negatives, still work', () => {
  assert.equal(mean([-2, 2, 6]), 2);
  assert.equal(median([-3, Infinity, 0]), 0);
  assert.deepEqual(mode([-1, -1, 2]), [-1]);
  assert.equal(percentile([1, 2, 3], 100), 3);
});

test('histogram counts values into equal-width bins', () => {
  assert.deepEqual(histogram([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 2), [
    { from: 0, to: 5, count: 5 },
    { from: 5, to: 10, count: 6 },
  ]);
});

test('histogram puts the maximum in the last bin and counts every value', () => {
  const data = [1, 2, 2, 3, 9, 10, 4.5, -3];
  const h = histogram(data, 4);
  assert.equal(h.length, 4);
  assert.equal(h[0].from, -3);
  assert.equal(h[3].to, 10);
  assert.equal(h[3].count >= 1, true);
  assert.equal(h.reduce((s, b) => s + b.count, 0), data.length);
});

test('histogram of identical values puts everything in the first bin', () => {
  assert.deepEqual(histogram([4, 4, 4], 3), [
    { from: 4, to: 4, count: 3 },
    { from: 4, to: 4, count: 0 },
    { from: 4, to: 4, count: 0 },
  ]);
});

test('histogram validates its arguments', () => {
  assert.throws(() => histogram([], 3), RangeError);
  assert.throws(() => histogram([1, 'x'], 3), TypeError);
  assert.throws(() => histogram('abc', 3), TypeError);
  assert.throws(() => histogram([1, 2], '3'), TypeError);
  assert.throws(() => histogram([1, 2], NaN), TypeError);
  assert.throws(() => histogram([1, 2], 0), RangeError);
  assert.throws(() => histogram([1, 2], 2.5), RangeError);
  assert.throws(() => histogram([1, 2], -1), RangeError);
});

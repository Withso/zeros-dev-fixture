import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mean, median, mode, variance, stddev, percentile } from './stats.mjs';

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

test('mode returns the most frequent value', () => {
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

test('variance computes population variance', () => {
  assert.equal(variance([2, 4, 4, 4, 5, 5, 7, 9]), 4);
});

test('variance of a single value or identical values is 0', () => {
  assert.equal(variance([5]), 0);
  assert.equal(variance([3, 3, 3]), 0);
});

test('variance with { sample: true } divides by n - 1', () => {
  assert.equal(variance([1, 2, 3, 4], { sample: true }), 5 / 3);
});

test('sample variance of a single value throws RangeError', () => {
  assert.throws(() => variance([5], { sample: true }), RangeError);
});

test('variance rejects empty and invalid input', () => {
  assert.throws(() => variance([]), RangeError);
  assert.throws(() => variance('abc'), TypeError);
  assert.throws(() => variance([1, NaN]), TypeError);
});

test('stddev computes population standard deviation', () => {
  assert.equal(stddev([2, 4, 4, 4, 5, 5, 7, 9]), 2);
});

test('stddev of identical values is 0', () => {
  assert.equal(stddev([7, 7, 7]), 0);
});

test('stddev with { sample: true } uses sample variance', () => {
  assert.equal(stddev([1, 2, 3, 4], { sample: true }), Math.sqrt(5 / 3));
});

test('stddev is the square root of variance', () => {
  const data = [1, 5, 9, 14];
  assert.equal(stddev(data), Math.sqrt(variance(data)));
});

test('stddev rejects empty and invalid input', () => {
  assert.throws(() => stddev([]), RangeError);
  assert.throws(() => stddev([1, '2']), TypeError);
  assert.throws(() => stddev([5], { sample: true }), RangeError);
});

test('percentile 0 and 100 return min and max', () => {
  assert.equal(percentile([5, 1, 9, 3], 0), 1);
  assert.equal(percentile([5, 1, 9, 3], 100), 9);
});

test('percentile 50 matches the median', () => {
  assert.equal(percentile([3, 1, 2], 50), median([3, 1, 2]));
  assert.equal(percentile([4, 1, 3, 2], 50), median([4, 1, 3, 2]));
});

test('percentile interpolates linearly between ranks', () => {
  assert.equal(percentile([1, 2, 3, 4, 5], 25), 2);
  assert.equal(percentile([10, 20, 30, 40], 25), 17.5);
  assert.equal(percentile([10, 20, 30, 40], 90), 37);
});

test('percentile of a single value is that value', () => {
  assert.equal(percentile([7], 0), 7);
  assert.equal(percentile([7], 63), 7);
});

test('percentile does not mutate its input', () => {
  const input = [3, 1, 2];
  percentile(input, 50);
  assert.deepEqual(input, [3, 1, 2]);
});

test('percentile rejects invalid input and out-of-range p', () => {
  assert.throws(() => percentile([], 50), RangeError);
  assert.throws(() => percentile([1, 2], -1), RangeError);
  assert.throws(() => percentile([1, 2], 101), RangeError);
  assert.throws(() => percentile([1, 2], '50'), TypeError);
  assert.throws(() => percentile([1, 2], NaN), TypeError);
  assert.throws(() => percentile([1, NaN], 50), TypeError);
});

const allFunctions = {
  mean,
  median,
  mode,
  variance,
  stddev,
  percentile: (values) => percentile(values, 50),
};

test('every function throws TypeError for non-array arguments', () => {
  const notArrays = [undefined, null, 5, 'abc', true, {}, { length: 2, 0: 1, 1: 2 }, new Set([1, 2]), () => [1]];
  for (const [name, fn] of Object.entries(allFunctions)) {
    for (const bad of notArrays) {
      assert.throws(() => fn(bad), TypeError, `${name}(${String(bad)})`);
    }
  }
});

test('every function throws TypeError for arrays containing non-numbers', () => {
  const badEntries = [undefined, null, '2', true, {}, [2], 2n, NaN];
  for (const [name, fn] of Object.entries(allFunctions)) {
    for (const bad of badEntries) {
      assert.throws(() => fn([1, bad, 3]), TypeError, `${name}([1, ${String(bad)}, 3])`);
    }
    assert.throws(() => fn([1, , 3]), TypeError, `${name} with a sparse array`);
  }
});

test('percentile throws TypeError for a non-numeric p', () => {
  for (const bad of [undefined, null, '50', true, {}, NaN]) {
    assert.throws(() => percentile([1, 2, 3], bad), TypeError, String(bad));
  }
});

test('non-array input is rejected before empty-array handling', () => {
  for (const fn of Object.values(allFunctions)) {
    assert.throws(() => fn(''), TypeError);
  }
});

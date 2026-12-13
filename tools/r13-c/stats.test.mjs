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

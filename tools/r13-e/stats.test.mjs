import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mean, median, mode, variance, stddev } from './stats.mjs';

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

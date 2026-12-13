import test from 'node:test';
import assert from 'node:assert/strict';
import { mean, median, mode, variance, stddev } from './stats.mjs';

test('mean', () => {
  assert.equal(mean([1, 2, 3, 4]), 2.5);
  assert.equal(mean([5]), 5);
  assert.equal(mean([-1, 1]), 0);
});

test('median of odd-length array', () => {
  assert.equal(median([3, 1, 2]), 2);
});

test('median of even-length array', () => {
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('median does not mutate input', () => {
  const input = [3, 1, 2];
  median(input);
  assert.deepEqual(input, [3, 1, 2]);
});

test('mode with a single winner', () => {
  assert.deepEqual(mode([1, 2, 2, 3]), [2]);
});

test('mode with ties returns all, ascending', () => {
  assert.deepEqual(mode([3, 1, 3, 1, 2]), [1, 3]);
});

test('mode when all values are unique returns every value', () => {
  assert.deepEqual(mode([3, 1, 2]), [1, 2, 3]);
});

test('empty arrays throw RangeError', () => {
  for (const fn of [mean, median, mode]) {
    assert.throws(() => fn([]), RangeError);
  }
});

test('non-arrays and non-numeric entries throw TypeError', () => {
  for (const fn of [mean, median, mode]) {
    assert.throws(() => fn('123'), TypeError);
    assert.throws(() => fn([1, '2']), TypeError);
    assert.throws(() => fn([1, NaN]), TypeError);
  }
});

test('variance of a known population', () => {
  assert.equal(variance([2, 4, 4, 4, 5, 5, 7, 9]), 4);
});

test('variance of identical values is zero', () => {
  assert.equal(variance([3, 3, 3]), 0);
  assert.equal(variance([7]), 0);
});

test('sample variance divides by n - 1', () => {
  assert.equal(variance([1, 2, 3, 4], { sample: true }), 5 / 3);
  assert.equal(variance([1, 2, 3, 4]), 1.25);
});

test('sample variance of a single value throws RangeError', () => {
  assert.throws(() => variance([5], { sample: true }), RangeError);
});

test('variance validates input and does not mutate it', () => {
  assert.throws(() => variance([]), RangeError);
  assert.throws(() => variance([1, '2']), TypeError);
  const input = [1, 2, 3];
  variance(input);
  assert.deepEqual(input, [1, 2, 3]);
});

test('stddev of a known population', () => {
  assert.equal(stddev([2, 4, 4, 4, 5, 5, 7, 9]), 2);
});

test('stddev of identical values is zero', () => {
  assert.equal(stddev([3, 3, 3]), 0);
});

test('sample stddev is sqrt of sample variance', () => {
  assert.equal(stddev([1, 2, 3, 4], { sample: true }), Math.sqrt(5 / 3));
});

test('stddev is the square root of variance', () => {
  const data = [1, 5, 9, 12];
  assert.equal(stddev(data), Math.sqrt(variance(data)));
});

test('stddev validates input', () => {
  assert.throws(() => stddev([]), RangeError);
  assert.throws(() => stddev([1, NaN]), TypeError);
  assert.throws(() => stddev([5], { sample: true }), RangeError);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mean, median, mode, variance, stddev, percentile, histogram, range, iqr } from './stats.mjs';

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

test('percentile 0 and 100 return min and max', () => {
  assert.equal(percentile([5, 1, 9, 3], 0), 1);
  assert.equal(percentile([5, 1, 9, 3], 100), 9);
});

test('percentile 50 matches median', () => {
  assert.equal(percentile([3, 1, 2], 50), median([3, 1, 2]));
  assert.equal(percentile([4, 1, 3, 2], 50), median([4, 1, 3, 2]));
});

test('percentile interpolates between ranks', () => {
  assert.equal(percentile([1, 2, 3, 4, 5], 25), 2);
  assert.equal(percentile([1, 2, 3, 4], 25), 1.75);
  assert.equal(percentile([10, 20], 90), 19);
});

test('percentile of a single value is that value', () => {
  assert.equal(percentile([7], 0), 7);
  assert.equal(percentile([7], 63), 7);
});

test('percentile does not mutate input', () => {
  const input = [3, 1, 2];
  percentile(input, 50);
  assert.deepEqual(input, [3, 1, 2]);
});

test('percentile validates values and p', () => {
  assert.throws(() => percentile([], 50), RangeError);
  assert.throws(() => percentile([1, '2'], 50), TypeError);
  assert.throws(() => percentile([1, 2], -1), RangeError);
  assert.throws(() => percentile([1, 2], 101), RangeError);
  assert.throws(() => percentile([1, 2], '50'), TypeError);
  assert.throws(() => percentile([1, 2], NaN), TypeError);
});

const BAD_CONTAINERS = [undefined, null, 5, 'abc', {}, { length: 2, 0: 1, 1: 2 }, new Set([1, 2]), new Float64Array([1, 2])];
const BAD_ENTRIES = [undefined, null, '1', true, {}, [], 1n, Symbol('x'), NaN, new Number(1)];
const ALL_FUNCTIONS = {
  mean,
  median,
  mode,
  variance,
  stddev,
  percentile: (values) => percentile(values, 50),
};

for (const [name, fn] of Object.entries(ALL_FUNCTIONS)) {
  test(`${name} throws TypeError for non-array input`, () => {
    for (const bad of BAD_CONTAINERS) {
      assert.throws(() => fn(bad), TypeError, `${name}(${String(bad)})`);
    }
  });

  test(`${name} throws TypeError for non-number entries`, () => {
    for (const bad of BAD_ENTRIES) {
      assert.throws(() => fn([1, bad, 3]), TypeError, `${name}([1, ${String(bad)}, 3])`);
    }
    // sparse array holes count as non-numbers too
    assert.throws(() => fn([1, , 3]), TypeError);
  });
}

test('sample option does not bypass type checks', () => {
  assert.throws(() => variance('abc', { sample: true }), TypeError);
  assert.throws(() => stddev([1, '2'], { sample: true }), TypeError);
});

test('histogram splits the range into equal-width bins', () => {
  assert.deepEqual(histogram([1, 2, 3, 4, 5, 6, 7, 8], 4), [
    { start: 1, end: 2.75, count: 2 },
    { start: 2.75, end: 4.5, count: 2 },
    { start: 4.5, end: 6.25, count: 2 },
    { start: 6.25, end: 8, count: 2 },
  ]);
});

test('histogram includes max in the last bin and counts every value', () => {
  const h = histogram([0, 5, 5, 10, 10], 2);
  assert.deepEqual(h.map((b) => b.count), [1, 4]);
  assert.equal(h[1].end, 10);
  assert.equal(h.reduce((s, b) => s + b.count, 0), 5);
});

test('histogram handles identical values and a single bin', () => {
  assert.deepEqual(histogram([3, 3, 3], 2), [
    { start: 3, end: 3, count: 3 },
    { start: 3, end: 3, count: 0 },
  ]);
  assert.deepEqual(histogram([1, 2, 9], 1), [{ start: 1, end: 9, count: 3 }]);
});

test('histogram validates values and bins, and does not mutate input', () => {
  assert.throws(() => histogram([], 3), RangeError);
  assert.throws(() => histogram([1, '2'], 3), TypeError);
  assert.throws(() => histogram([1, 2], '3'), TypeError);
  assert.throws(() => histogram([1, 2], NaN), TypeError);
  assert.throws(() => histogram([1, 2], 0), RangeError);
  assert.throws(() => histogram([1, 2], 2.5), RangeError);
  const input = [3, 1, 2];
  histogram(input, 2);
  assert.deepEqual(input, [3, 1, 2]);
});

test('range is max minus min', () => {
  assert.equal(range([3, 1, 9, 4]), 8);
  assert.equal(range([-5, -2]), 3);
  assert.equal(range([2.5, 0.5]), 2);
});

test('range of a single or identical values is zero', () => {
  assert.equal(range([7]), 0);
  assert.equal(range([4, 4, 4]), 0);
});

test('range validates input and does not mutate it', () => {
  assert.throws(() => range([]), RangeError);
  assert.throws(() => range('abc'), TypeError);
  assert.throws(() => range([1, '2']), TypeError);
  assert.throws(() => range([1, NaN]), TypeError);
  const input = [3, 1, 2];
  range(input);
  assert.deepEqual(input, [3, 1, 2]);
});

test('iqr is the 75th minus the 25th percentile', () => {
  assert.equal(iqr([1, 2, 3, 4, 5]), 2);
  assert.equal(iqr([1, 2, 3, 4]), 1.5);
  assert.equal(iqr([9, 1, 5, 3, 7]), 4);
});

test('iqr of a single or identical values is zero', () => {
  assert.equal(iqr([7]), 0);
  assert.equal(iqr([4, 4, 4, 4]), 0);
});

test('iqr validates input and does not mutate it', () => {
  assert.throws(() => iqr([]), RangeError);
  assert.throws(() => iqr('abc'), TypeError);
  assert.throws(() => iqr([1, '2']), TypeError);
  const input = [3, 1, 2];
  iqr(input);
  assert.deepEqual(input, [3, 1, 2]);
});

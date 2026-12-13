import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mean, median, mode, variance, stddev, percentile } from './stats.mjs';

test('mean of several numbers', () => {
  assert.equal(mean([1, 2, 3, 4]), 2.5);
  assert.equal(mean([-1, 1]), 0);
  assert.equal(mean([7]), 7);
});

test('median of odd-length arrays', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([5]), 5);
});

test('median of even-length arrays averages the middle pair', () => {
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([10, 20]), 15);
});

test('median does not mutate its input and sorts numerically', () => {
  const input = [10, 9, 100, 1];
  assert.equal(median(input), 9.5);
  assert.deepEqual(input, [10, 9, 100, 1]);
});

test('mode with a single most frequent value', () => {
  assert.deepEqual(mode([1, 2, 2, 3]), [2]);
  assert.deepEqual(mode([5]), [5]);
});

test('mode returns all tied values in ascending order', () => {
  assert.deepEqual(mode([3, 1, 3, 1, 2]), [1, 3]);
  assert.deepEqual(mode([1, 2, 3]), [1, 2, 3]);
});

test('mode treats 0 and -0 as the same value', () => {
  assert.deepEqual(mode([0, -0, 1]), [0]);
});

test('invalid input throws TypeError', () => {
  for (const fn of [mean, median, mode]) {
    assert.throws(() => fn([]), TypeError);
    assert.throws(() => fn('123'), TypeError);
    assert.throws(() => fn(undefined), TypeError);
    assert.throws(() => fn([1, '2']), TypeError);
    assert.throws(() => fn([1, NaN]), TypeError);
    assert.throws(() => fn([1, Infinity]), TypeError);
  }
});

test('variance of a known data set (population)', () => {
  assert.equal(variance([2, 4, 4, 4, 5, 5, 7, 9]), 4);
});

test('variance of a single value or identical values is 0', () => {
  assert.equal(variance([5]), 0);
  assert.equal(variance([3, 3, 3]), 0);
});

test('sample variance divides by n - 1', () => {
  assert.equal(variance([1, 2, 3, 4], { sample: true }), 5 / 3);
  assert.equal(variance([1, 2, 3, 4]), 1.25);
});

test('sample variance of a single value throws TypeError', () => {
  assert.throws(() => variance([5], { sample: true }), TypeError);
});

test('variance rejects invalid input and does not mutate it', () => {
  assert.throws(() => variance([]), TypeError);
  assert.throws(() => variance([1, NaN]), TypeError);
  assert.throws(() => variance('abc'), TypeError);
  const input = [3, 1, 2];
  variance(input);
  assert.deepEqual(input, [3, 1, 2]);
});

test('stddev of a known data set (population)', () => {
  assert.equal(stddev([2, 4, 4, 4, 5, 5, 7, 9]), 2);
});

test('stddev of a single value or identical values is 0', () => {
  assert.equal(stddev([5]), 0);
  assert.equal(stddev([3, 3, 3]), 0);
});

test('sample stddev is the square root of sample variance', () => {
  assert.equal(stddev([1, 2, 3, 4], { sample: true }), Math.sqrt(5 / 3));
});

test('stddev is the square root of variance', () => {
  const data = [1, 5, 9, 12];
  assert.equal(stddev(data), Math.sqrt(variance(data)));
});

test('stddev rejects invalid input', () => {
  assert.throws(() => stddev([]), TypeError);
  assert.throws(() => stddev([1, Infinity]), TypeError);
  assert.throws(() => stddev([5], { sample: true }), TypeError);
});

test('percentile 0 and 100 give the minimum and maximum', () => {
  const data = [7, 1, 9, 3];
  assert.equal(percentile(data, 0), 1);
  assert.equal(percentile(data, 100), 9);
});

test('percentile 50 equals the median', () => {
  assert.equal(percentile([3, 1, 2], 50), median([3, 1, 2]));
  assert.equal(percentile([4, 1, 3, 2], 50), median([4, 1, 3, 2]));
});

test('percentile interpolates linearly between ranks', () => {
  assert.equal(percentile([1, 2, 3, 4, 5], 25), 2);
  assert.equal(percentile([1, 2, 3, 4], 25), 1.75);
  assert.equal(percentile([10, 20], 90), 19);
});

test('percentile of a single value is that value', () => {
  assert.equal(percentile([42], 0), 42);
  assert.equal(percentile([42], 37.5), 42);
  assert.equal(percentile([42], 100), 42);
});

test('percentile does not mutate its input', () => {
  const input = [5, 3, 1, 4];
  percentile(input, 75);
  assert.deepEqual(input, [5, 3, 1, 4]);
});

test('percentile rejects invalid values and invalid p', () => {
  assert.throws(() => percentile([], 50), TypeError);
  assert.throws(() => percentile([1, NaN], 50), TypeError);
  assert.throws(() => percentile([1, 2], '50'), TypeError);
  assert.throws(() => percentile([1, 2], NaN), TypeError);
  assert.throws(() => percentile([1, 2], undefined), TypeError);
  assert.throws(() => percentile([1, 2], -1), RangeError);
  assert.throws(() => percentile([1, 2], 100.5), RangeError);
});

// Every exported function, called with a bad `values` argument.
const allFunctions = {
  mean: (v) => mean(v),
  median: (v) => median(v),
  mode: (v) => mode(v),
  variance: (v) => variance(v),
  sampleVariance: (v) => variance(v, { sample: true }),
  stddev: (v) => stddev(v),
  sampleStddev: (v) => stddev(v, { sample: true }),
  percentile: (v) => percentile(v, 50),
};

test('every function throws TypeError for non-array arguments', () => {
  const notArrays = [
    undefined,
    null,
    42,
    '1,2,3',
    true,
    {},
    { length: 2, 0: 1, 1: 2 },
    new Set([1, 2]),
    new Float64Array([1, 2]),
    () => [1, 2],
  ];
  for (const [name, fn] of Object.entries(allFunctions)) {
    for (const bad of notArrays) {
      assert.throws(() => fn(bad), TypeError, `${name}(${String(bad)})`);
    }
  }
});

test('every function throws TypeError for arrays containing non-numbers', () => {
  const badElements = [
    undefined,
    null,
    '2',
    true,
    {},
    [2],
    10n,
    Symbol('x'),
    new Number(2),
    NaN,
    Infinity,
    -Infinity,
  ];
  for (const [name, fn] of Object.entries(allFunctions)) {
    for (const bad of badElements) {
      assert.throws(() => fn([1, bad, 3]), TypeError, `${name} with ${String(bad)}`);
      assert.throws(() => fn([bad]), TypeError, `${name} with only ${String(bad)}`);
    }
  }
});

test('every function throws TypeError for empty and sparse arrays', () => {
  for (const [name, fn] of Object.entries(allFunctions)) {
    assert.throws(() => fn([]), TypeError, `${name}([])`);
    assert.throws(() => fn([1, , 3]), TypeError, `${name} sparse`);
    assert.throws(() => fn(new Array(3)), TypeError, `${name} new Array(3)`);
  }
});

test('percentile throws TypeError for a non-number p', () => {
  for (const bad of [undefined, null, '50', true, {}, [50], 50n, NaN, Infinity]) {
    assert.throws(() => percentile([1, 2, 3], bad), TypeError, `p = ${String(bad)}`);
  }
});

test('valid arrays still work after the validation checks', () => {
  assert.equal(mean([1, 2, 3]), 2);
  assert.equal(percentile([1, 2, 3], 50), 2);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { mean, median, mode, variance, stddev, percentile } from "./stats.mjs";

test("mean averages values", () => {
  assert.equal(mean([1, 2, 3, 4]), 2.5);
  assert.equal(mean([5]), 5);
  assert.equal(mean([-1, 1]), 0);
});

test("median of odd-length array is the middle value", () => {
  assert.equal(median([3, 1, 2]), 2);
});

test("median of even-length array averages the middle two", () => {
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("median does not mutate its input", () => {
  const input = [3, 1, 2];
  median(input);
  assert.deepEqual(input, [3, 1, 2]);
});

test("mode returns the most frequent value", () => {
  assert.deepEqual(mode([1, 2, 2, 3]), [2]);
});

test("mode returns all tied values in ascending order", () => {
  assert.deepEqual(mode([3, 1, 3, 1, 2]), [1, 3]);
  assert.deepEqual(mode([1, 2, 3]), [1, 2, 3]);
});

test("empty arrays throw RangeError", () => {
  for (const fn of [mean, median, mode]) {
    assert.throws(() => fn([]), RangeError);
  }
});

test("non-array and non-number input throws TypeError", () => {
  for (const fn of [mean, median, mode]) {
    assert.throws(() => fn("abc"), TypeError);
    assert.throws(() => fn([1, "2"]), TypeError);
  }
});

test("variance of known data set", () => {
  assert.equal(variance([2, 4, 4, 4, 5, 5, 7, 9]), 4);
});

test("variance of a single value or constant values is zero", () => {
  assert.equal(variance([5]), 0);
  assert.equal(variance([3, 3, 3]), 0);
});

test("variance is order-independent and handles negatives", () => {
  assert.equal(variance([-1, 1]), 1);
  assert.equal(variance([9, 2, 7, 4, 5, 4, 5, 4]), 4);
});

test("variance does not mutate its input", () => {
  const input = [1, 2, 3];
  variance(input);
  assert.deepEqual(input, [1, 2, 3]);
});

test("variance rejects empty and invalid input", () => {
  assert.throws(() => variance([]), RangeError);
  assert.throws(() => variance("abc"), TypeError);
  assert.throws(() => variance([1, "2"]), TypeError);
});

test("stddev of known data set", () => {
  assert.equal(stddev([2, 4, 4, 4, 5, 5, 7, 9]), 2);
});

test("stddev of a single value or constant values is zero", () => {
  assert.equal(stddev([5]), 0);
  assert.equal(stddev([3, 3, 3]), 0);
});

test("stddev is the square root of variance", () => {
  const data = [1, 2, 3, 4];
  assert.equal(stddev(data), Math.sqrt(variance(data)));
  assert.ok(Math.abs(stddev(data) - 1.118033988749895) < 1e-12);
});

test("stddev handles negatives", () => {
  assert.equal(stddev([-1, 1]), 1);
});

test("stddev rejects empty and invalid input", () => {
  assert.throws(() => stddev([]), RangeError);
  assert.throws(() => stddev("abc"), TypeError);
  assert.throws(() => stddev([1, "2"]), TypeError);
});

test("percentile 0 and 100 return min and max", () => {
  assert.equal(percentile([5, 1, 9, 3], 0), 1);
  assert.equal(percentile([5, 1, 9, 3], 100), 9);
});

test("percentile 50 matches the median", () => {
  assert.equal(percentile([3, 1, 2], 50), 2);
  assert.equal(percentile([4, 1, 3, 2], 50), median([4, 1, 3, 2]));
});

test("percentile interpolates between ranks", () => {
  assert.equal(percentile([1, 2, 3, 4, 5], 25), 2);
  assert.equal(percentile([10, 20], 25), 12.5);
  assert.equal(percentile([1, 2, 3, 4], 75), 3.25);
});

test("percentile of a single value is that value", () => {
  assert.equal(percentile([7], 0), 7);
  assert.equal(percentile([7], 42), 7);
  assert.equal(percentile([7], 100), 7);
});

test("percentile does not mutate its input", () => {
  const input = [3, 1, 2];
  percentile(input, 50);
  assert.deepEqual(input, [3, 1, 2]);
});

test("percentile rejects invalid values and p", () => {
  assert.throws(() => percentile([], 50), RangeError);
  assert.throws(() => percentile([1, "2"], 50), TypeError);
  assert.throws(() => percentile([1, 2], -1), RangeError);
  assert.throws(() => percentile([1, 2], 101), RangeError);
  assert.throws(() => percentile([1, 2], "50"), TypeError);
  assert.throws(() => percentile([1, 2], NaN), TypeError);
});

const allFunctions = {
  mean,
  median,
  mode,
  variance,
  stddev,
  percentile: (values) => percentile(values, 50),
};

const nonArrays = [
  undefined,
  null,
  42,
  "123",
  true,
  {},
  { length: 2, 0: 1, 1: 2 },
  new Set([1, 2]),
  new Float64Array([1, 2]),
];

const badElements = [undefined, null, "1", true, 1n, {}, [1], NaN];

for (const [name, fn] of Object.entries(allFunctions)) {
  test(`${name} throws TypeError for non-array input`, () => {
    for (const bad of nonArrays) {
      assert.throws(() => fn(bad), TypeError, `${name}(${String(bad)})`);
    }
  });

  test(`${name} throws TypeError for non-number elements`, () => {
    for (const bad of badElements) {
      assert.throws(() => fn([1, bad, 3]), TypeError, `${name}([1, ${String(bad)}, 3])`);
    }
    // sparse array holes read as undefined
    assert.throws(() => fn([1, , 3]), TypeError);
  });
}

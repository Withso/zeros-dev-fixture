// Basic descriptive statistics for arrays of numbers.
// Every function throws a TypeError for a non-array, an empty array, or an
// array containing anything that is not a finite number.

function validate(values) {
  if (!Array.isArray(values)) {
    throw new TypeError('values must be an array');
  }
  if (values.length === 0) {
    throw new TypeError('values must not be empty');
  }
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new TypeError(`values must be finite numbers, got ${String(v)}`);
    }
  }
}

/** Arithmetic mean. */
export function mean(values) {
  validate(values);
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/** Median; for an even count, the average of the two middle values. */
export function median(values) {
  validate(values);
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Mode(s): an array of the most frequent value(s), sorted ascending.
 * If several values tie, all of them are returned.
 */
export function mode(values) {
  validate(values);
  const counts = new Map();
  let max = 0;
  for (const v of values) {
    // Normalise -0 to 0 so they count as the same value.
    const key = v === 0 ? 0 : v;
    const c = (counts.get(key) ?? 0) + 1;
    counts.set(key, c);
    if (c > max) max = c;
  }
  const result = [];
  for (const [value, count] of counts) {
    if (count === max) result.push(value);
  }
  return result.sort((a, b) => a - b);
}

/**
 * Variance. Population variance (divide by n) by default; pass
 * `{ sample: true }` for sample variance (divide by n - 1, needs n >= 2).
 */
export function variance(values, { sample = false } = {}) {
  validate(values);
  if (sample && values.length < 2) {
    throw new TypeError('sample variance needs at least two values');
  }
  const m = mean(values);
  let sumSq = 0;
  for (const v of values) sumSq += (v - m) ** 2;
  return sumSq / (sample ? values.length - 1 : values.length);
}

/** Standard deviation: square root of `variance`, with the same options. */
export function stddev(values, options) {
  return Math.sqrt(variance(values, options));
}

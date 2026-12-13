// Basic descriptive statistics for arrays of numbers.
// Every function throws a TypeError for a non-array, an empty array, or an
// array containing anything that is not a finite number.
//
// The paired functions (covariance, correlation, linearRegression) take two
// such arrays of the same length (a RangeError otherwise). Results that do not
// exist, such as the correlation of constant data, are a RangeError.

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

/**
 * p-th percentile (0 <= p <= 100) using linear interpolation between the
 * closest ranks (the "inclusive" method; percentile(v, 50) equals median(v)).
 * Throws a TypeError if p is not a finite number and a RangeError if it is
 * outside 0..100.
 */
export function percentile(values, p) {
  validate(values);
  if (typeof p !== 'number' || !Number.isFinite(p)) {
    throw new TypeError(`p must be a finite number, got ${String(p)}`);
  }
  if (p < 0 || p > 100) {
    throw new RangeError(`p must be between 0 and 100, got ${p}`);
  }
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

function validatePair(xs, ys) {
  validate(xs);
  validate(ys);
  if (xs.length !== ys.length) {
    throw new RangeError(`xs and ys must have the same length, got ${xs.length} and ${ys.length}`);
  }
}

/**
 * Covariance of two equally long arrays. Population covariance (divide by n)
 * by default; `{ sample: true }` divides by n - 1 (needs n >= 2).
 */
export function covariance(xs, ys, { sample = false } = {}) {
  validatePair(xs, ys);
  if (sample && xs.length < 2) {
    throw new TypeError('sample covariance needs at least two values');
  }
  const mx = mean(xs);
  const my = mean(ys);
  let sum = 0;
  for (let i = 0; i < xs.length; i++) sum += (xs[i] - mx) * (ys[i] - my);
  return sum / (sample ? xs.length - 1 : xs.length);
}

/** Pearson correlation coefficient, from -1 to 1. A RangeError if either array is constant. */
export function correlation(xs, ys) {
  validatePair(xs, ys);
  const sx = stddev(xs);
  const sy = stddev(ys);
  if (sx === 0 || sy === 0) {
    throw new RangeError('correlation is undefined when all values of xs or ys are equal');
  }
  // Clamp: rounding may push a perfect correlation a hair past 1.
  return Math.max(-1, Math.min(1, covariance(xs, ys) / (sx * sy)));
}

/**
 * Least-squares line y = slope * x + intercept through the points (xs[i], ys[i]),
 * with `r2`, the share of the variance of ys the line explains (1 is a perfect
 * fit; constant ys on a non-constant xs fit perfectly with slope 0). A RangeError
 * if all xs are equal, since the line is then not determined.
 */
export function linearRegression(xs, ys) {
  validatePair(xs, ys);
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx === 0) {
    throw new RangeError('regression is undefined when all values of xs are equal');
  }
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r2 = syy === 0 ? 1 : Math.min(1, (sxy * sxy) / (sxx * syy));
  return { slope, intercept, r2 };
}

/**
 * Z-scores: how many standard deviations each value is from the mean. Uses
 * population statistics unless `{ sample: true }`. A RangeError for constant data.
 */
export function zScores(values, options) {
  const sd = stddev(values, options);
  if (sd === 0) {
    throw new RangeError('z-scores are undefined when all values are equal');
  }
  const m = mean(values);
  return values.map((v) => (v - m) / sd);
}

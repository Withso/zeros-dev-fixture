function validate(values) {
  if (!Array.isArray(values)) {
    throw new TypeError('Expected an array of numbers');
  }
  if (values.length === 0) {
    throw new RangeError('Expected a non-empty array');
  }
  for (const v of values) {
    if (typeof v !== 'number' || Number.isNaN(v)) {
      throw new TypeError(`Expected only numbers, got ${String(v)}`);
    }
  }
}

export function mean(values) {
  validate(values);
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

export function median(values) {
  validate(values);
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Returns an ascending array of the most frequent values
 * (more than one entry when there is a tie).
 */
export function mode(values) {
  validate(values);
  const counts = new Map();
  let max = 0;
  for (const v of values) {
    const n = (counts.get(v) ?? 0) + 1;
    counts.set(v, n);
    if (n > max) max = n;
  }
  return [...counts.entries()]
    .filter(([, n]) => n === max)
    .map(([v]) => v)
    .sort((a, b) => a - b);
}

/**
 * Population variance by default; pass { sample: true } for sample variance
 * (divides by n - 1, requires at least two values).
 */
export function variance(values, { sample = false } = {}) {
  validate(values);
  if (sample && values.length < 2) {
    throw new RangeError('Sample variance requires at least two values');
  }
  const m = mean(values);
  let sumSq = 0;
  for (const v of values) sumSq += (v - m) ** 2;
  return sumSq / (sample ? values.length - 1 : values.length);
}

export function stddev(values, options) {
  return Math.sqrt(variance(values, options));
}

/**
 * p-th percentile (0-100) using linear interpolation between closest ranks
 * (the same method as NumPy's default).
 */
export function percentile(values, p) {
  validate(values);
  if (typeof p !== 'number' || Number.isNaN(p)) {
    throw new TypeError('Expected p to be a number');
  }
  if (p < 0 || p > 100) {
    throw new RangeError('Expected p between 0 and 100');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

/**
 * Equal-width histogram over [min, max]. Returns `bins` entries of
 * { start, end, count }; every bin is [start, end) except the last, which
 * also includes max. If all values are equal, every bin has start = end = min
 * and all values are counted in the first bin.
 */
export function histogram(values, bins) {
  validate(values);
  if (typeof bins !== 'number' || Number.isNaN(bins)) {
    throw new TypeError('Expected bins to be a number');
  }
  if (!Number.isInteger(bins) || bins < 1) {
    throw new RangeError('Expected bins to be a positive integer');
  }
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const width = (max - min) / bins;
  const result = Array.from({ length: bins }, (_, i) => ({
    start: min + i * width,
    end: i === bins - 1 ? max : min + (i + 1) * width,
    count: 0,
  }));
  for (const v of values) {
    const i = width === 0 ? 0 : Math.min(Math.floor((v - min) / width), bins - 1);
    result[i].count++;
  }
  return result;
}

/** Difference between the largest and smallest value. */
export function range(values) {
  validate(values);
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return max - min;
}

/** Interquartile range: the 75th percentile minus the 25th percentile. */
export function iqr(values) {
  return percentile(values, 75) - percentile(values, 25);
}

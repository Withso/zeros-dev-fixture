function validate(values) {
  if (!Array.isArray(values)) {
    throw new TypeError('values must be an array');
  }
  if (values.length === 0) {
    throw new RangeError('values must not be empty');
  }
  for (const v of values) {
    if (typeof v !== 'number' || Number.isNaN(v)) {
      throw new TypeError('values must contain only numbers');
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

// Returns an ascending array of the most frequent value(s); ties yield several.
export function mode(values) {
  validate(values);
  const counts = new Map();
  let max = 0;
  for (const v of values) {
    const key = Object.is(v, -0) ? 0 : v;
    const c = (counts.get(key) ?? 0) + 1;
    counts.set(key, c);
    if (c > max) max = c;
  }
  return [...counts]
    .filter(([, c]) => c === max)
    .map(([v]) => v)
    .sort((a, b) => a - b);
}

// Population variance (divides by n, not n - 1).
export function variance(values) {
  const m = mean(values);
  let sum = 0;
  for (const v of values) sum += (v - m) ** 2;
  return sum / values.length;
}

export function stddev(values) {
  return Math.sqrt(variance(values));
}

// Percentile with linear interpolation between closest ranks; p is 0-100.
export function percentile(values, p) {
  validate(values);
  if (typeof p !== 'number' || Number.isNaN(p)) {
    throw new TypeError('p must be a number');
  }
  if (p < 0 || p > 100) {
    throw new RangeError('p must be between 0 and 100');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

// Equal-width histogram between min and max. Returns [{ from, to, count }];
// bins are [from, to) except the last, which also includes max. If all values
// are equal, every edge is that value and the first bin holds every count.
export function histogram(values, bins) {
  validate(values);
  if (typeof bins !== 'number' || Number.isNaN(bins)) {
    throw new TypeError('bins must be a number');
  }
  if (!Number.isInteger(bins) || bins < 1) {
    throw new RangeError('bins must be a positive integer');
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const width = (max - min) / bins;
  const result = Array.from({ length: bins }, (_, i) => ({
    from: min + i * width,
    to: i === bins - 1 ? max : min + (i + 1) * width,
    count: 0,
  }));
  for (const v of values) {
    const i = width === 0 ? 0 : Math.min(Math.floor((v - min) / width), bins - 1);
    result[i].count++;
  }
  return result;
}

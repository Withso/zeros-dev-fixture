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

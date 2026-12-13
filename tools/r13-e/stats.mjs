function check(values) {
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
  check(values);
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

export function median(values) {
  check(values);
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Returns an ascending array of every value tied for most frequent.
export function mode(values) {
  check(values);
  const counts = new Map();
  let max = 0;
  for (const v of values) {
    const key = v === 0 ? 0 : v; // treat -0 and 0 as the same value
    const c = (counts.get(key) ?? 0) + 1;
    counts.set(key, c);
    if (c > max) max = c;
  }
  const result = [];
  for (const [v, c] of counts) {
    if (c === max) result.push(v);
  }
  return result.sort((a, b) => a - b);
}

// Population variance by default; pass { sample: true } for sample variance (n - 1).
export function variance(values, { sample = false } = {}) {
  check(values);
  if (sample && values.length < 2) {
    throw new RangeError('sample variance needs at least two values');
  }
  const m = mean(values);
  let sumSq = 0;
  for (const v of values) sumSq += (v - m) ** 2;
  return sumSq / (sample ? values.length - 1 : values.length);
}

export function stddev(values, options) {
  return Math.sqrt(variance(values, options));
}

// p-th percentile (0-100) using linear interpolation between closest ranks.
export function percentile(values, p) {
  check(values);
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

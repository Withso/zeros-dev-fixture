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

function check(values) {
  if (!Array.isArray(values)) {
    throw new TypeError("expected an array of numbers");
  }
  if (values.length === 0) {
    throw new RangeError("expected a non-empty array");
  }
  for (const v of values) {
    if (typeof v !== "number" || Number.isNaN(v)) {
      throw new TypeError(`expected a number, got ${Number.isNaN(v) ? "NaN" : typeof v}`);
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

// Returns an ascending array of the most frequent value(s); ties yield several.
export function mode(values) {
  check(values);
  const counts = new Map();
  let best = 0;
  for (const v of values) {
    const n = (counts.get(v) ?? 0) + 1;
    counts.set(v, n);
    if (n > best) best = n;
  }
  const result = [];
  for (const [v, n] of counts) if (n === best) result.push(v);
  return result.sort((a, b) => a - b);
}

// Population variance (divides by n).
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
  check(values);
  if (typeof p !== "number" || Number.isNaN(p)) {
    throw new TypeError("expected p to be a number");
  }
  if (p < 0 || p > 100) {
    throw new RangeError("expected p between 0 and 100");
  }
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

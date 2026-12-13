function check(values) {
  if (!Array.isArray(values)) {
    throw new TypeError("expected an array of numbers");
  }
  if (values.length === 0) {
    throw new RangeError("expected a non-empty array");
  }
  for (const v of values) {
    if (typeof v !== "number") {
      throw new TypeError(`expected a number, got ${typeof v}`);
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

import { parseCsv } from "./csv.ts";

export interface ColumnStats {
  column: string;
  count: number;
  nulls: number;
  nums: number;
  sum: number | null;
  mean: number | null;
  q1: number | null;
  median: number | null;
  q3: number | null;
  stdev: number | null;
  min: number | null;
  max: number | null;
  range: number | null;
  distinct: number;
  len: number | null;
  mode: string | null;
  freq: number | null;
}

export interface GroupStats {
  group: string;
  columns: ColumnStats[];
}

// Finite decimals only. Hex, NaN, and Infinity stay text so they still count.
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Per-column counts and numeric aggregates. The first record is the header. */
export function analyzeCsv(csv: string, delimiter = ","): ColumnStats[] {
  const { headers, rows } = readTable(csv, delimiter);
  return summarizeRows(headers, rows);
}

/** Columns named in `names`, in that order. A later repeat of a name is dropped. */
export function selectColumns(stats: readonly ColumnStats[], names: readonly string[]): ColumnStats[] {
  const byName = new Map(stats.map((stat) => [stat.column, stat]));
  const selected: ColumnStats[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) continue;
    const stat = byName.get(name);
    if (stat === undefined) throw new Error(`Unknown column ${JSON.stringify(name)}.`);
    seen.add(name);
    selected.push(stat);
  }
  return selected;
}

/** Same statistics for each distinct value of `column`, in first-seen order. */
export function groupCsv(csv: string, column: string, delimiter = ","): GroupStats[] {
  const { headers, rows } = readTable(csv, delimiter);
  const index = headers.indexOf(column);
  if (index === -1) throw new Error(`Unknown column ${JSON.stringify(column)}.`);

  const groups = new Map<string, string[][]>();
  for (const row of rows) {
    const key = (row[index] ?? "").trim();
    const bucket = groups.get(key);
    if (bucket) bucket.push(row);
    else groups.set(key, [row]);
  }

  return [...groups.entries()].map(([group, groupRows]) => ({
    group,
    columns: summarizeRows(headers, groupRows),
  }));
}

interface Table {
  headers: string[];
  rows: string[][];
}

function readTable(csv: string, delimiter: string): Table {
  const parsed = parseCsv(csv, delimiter);
  const rawHeaders = parsed[0];
  if (rawHeaders === undefined) {
    throw new Error("CSV file must contain a header row.");
  }

  const seen = new Set<string>();
  const headers = rawHeaders.map((header, index) => {
    const name = header.trim();
    if (name === "") throw new Error(`Column ${index + 1} has an empty header.`);
    if (seen.has(name)) throw new Error(`Duplicate column name: ${JSON.stringify(name)}.`);
    seen.add(name);
    return name;
  });
  return { headers, rows: parsed.slice(1) };
}

function summarizeRows(headers: readonly string[], rows: readonly string[][]): ColumnStats[] {
  return headers.map((column, index) => summarize(column, rows.map((row) => row[index] ?? "")));
}

// Empty and whitespace-only cells are ignored. distinct keeps the raw text, so
// surrounding spaces count. Numeric stats use finite decimals only.
function summarize(column: string, values: readonly string[]): ColumnStats {
  let count = 0;
  const distinct = new Set<string>();
  const numbers: number[] = [];
  const frequencies = new Map<string, number>();
  let mode: string | null = null;
  let freq = 0;
  let len = 0;

  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed === "") continue;
    count += 1;
    distinct.add(value);
    if (value.length > len) len = value.length;
    const seen = (frequencies.get(value) ?? 0) + 1;
    frequencies.set(value, seen);
    // A tie keeps the text that appeared first.
    if (mode === null || seen > freq) {
      mode = value;
      freq = seen;
    }
    if (!DECIMAL.test(trimmed)) continue;
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) continue;
    numbers.push(numeric);
  }

  const quartiles = quartilesOf(numbers);
  const min = extreme(numbers, "min");
  const max = extreme(numbers, "max");
  return {
    column,
    count,
    nulls: values.length - count,
    nums: numbers.length,
    sum: sumOf(numbers),
    mean: meanOf(numbers),
    q1: quartiles.q1,
    median: medianOf(numbers),
    q3: quartiles.q3,
    stdev: stdevOf(numbers),
    min,
    max,
    range: rangeOf(min, max),
    distinct: distinct.size,
    len: count === 0 ? null : len,
    mode,
    freq: mode === null ? null : freq,
  };
}

function rangeOf(min: number | null, max: number | null): number | null {
  if (min === null || max === null) return null;
  const range = max - min;
  if (!Number.isFinite(range)) return null;
  return finish(range);
}

function sumOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const value of values) {
    sum += value;
    if (!Number.isFinite(sum)) return null;
  }
  return finish(sum);
}

// Population standard deviation. A single number has deviation 0. A result that
// overflows to a non-finite value is omitted.
function stdevOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let mean = 0;
  let squared = 0;
  for (let i = 0; i < values.length; i++) {
    const value = values[i]!;
    const count = i + 1;
    const delta = value - mean;
    if (!Number.isFinite(delta)) return null;
    mean += delta / count;
    const next = value - mean;
    if (!Number.isFinite(next)) return null;
    squared += delta * next;
    if (!Number.isFinite(squared)) return null;
  }
  const variance = squared / values.length;
  if (!Number.isFinite(variance) || variance < 0) return null;
  return finish(Math.sqrt(variance));
}

function extreme(values: readonly number[], which: "min" | "max"): number | null {
  if (values.length === 0) return null;
  let chosen = values[0]!;
  for (let i = 1; i < values.length; i++) {
    const value = values[i]!;
    if (which === "min" ? value < chosen : value > chosen) chosen = value;
  }
  return finish(chosen);
}

// A running mean stays accurate for ordinary values. Subtracting opposites near
// the ends of the finite range overflows, so mix the two terms separately then.
function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let mean = 0;
  for (let i = 0; i < values.length; i++) {
    const numeric = values[i]!;
    const count = i + 1;
    const difference = numeric - mean;
    mean = Number.isFinite(difference)
      ? mean + difference / count
      : mean * ((count - 1) / count) + numeric / count;
  }
  return finish(mean);
}

// q1 and q3 are the medians of the lower and upper halves. An odd count greater
// than one leaves the middle value out of both halves. One number is both.
function quartilesOf(values: readonly number[]): { q1: number | null; q3: number | null } {
  if (values.length === 0) return { q1: null, q3: null };
  if (values.length === 1) {
    const only = medianOf(values);
    return { q1: only, q3: only };
  }
  const sorted = [...values].sort(compareNumbers);
  const mid = Math.floor(sorted.length / 2);
  const lower = sorted.slice(0, mid);
  const upper = sorted.length % 2 === 0 ? sorted.slice(mid) : sorted.slice(mid + 1);
  return { q1: medianOf(lower), q3: medianOf(upper) };
}

// Middle value, or the average of the two middle values when the count is even.
function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort(compareNumbers);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return finish(sorted[mid]!);
  return finish(average(sorted[mid - 1]!, sorted[mid]!));
}

function average(left: number, right: number): number {
  const difference = right - left;
  return Number.isFinite(difference) ? left + difference / 2 : left / 2 + right / 2;
}

function compareNumbers(left: number, right: number): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function finish(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  return Object.is(value, -0) ? 0 : value;
}

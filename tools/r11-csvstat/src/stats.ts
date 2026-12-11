import { parseCsv } from "./csv.ts";

export interface ColumnStats {
  column: string;
  count: number;
  min: number | null;
  max: number | null;
  sum: number | null;
  mean: number | null;
  median: number | null;
  stdev: number | null;
  distinct: number;
}

// Signs, decimals, and scientific notation. Hex, NaN, and Infinity stay text.
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export interface GroupStats {
  group: string;
  columns: ColumnStats[];
}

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
    const key = row[index]!.trim();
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
  const [rawHeaders, ...rows] = parseCsv(csv, delimiter);
  if (rawHeaders === undefined) {
    throw new Error("CSV file must contain a header row.");
  }

  const headers = rawHeaders.map((header, index) => {
    const name = header.trim();
    if (name === "") throw new Error(`Column ${index + 1} has an empty header.`);
    return name;
  });
  const seen = new Set<string>();
  for (const header of headers) {
    if (seen.has(header)) throw new Error(`Duplicate column name: ${JSON.stringify(header)}.`);
    seen.add(header);
  }
  return { headers, rows };
}

function summarizeRows(headers: readonly string[], rows: readonly string[][]): ColumnStats[] {
  return headers.map((column, index) => summarize(column, rows.map((row) => row[index]!)));
}

// Empty and whitespace-only cells are ignored. distinct keeps the raw text, so
// surrounding spaces count. Numeric stats use finite decimals only.
function summarize(column: string, values: readonly string[]): ColumnStats {
  let count = 0;
  const distinct = new Set<string>();
  const numbers: number[] = [];

  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed === "") continue;
    count += 1;
    distinct.add(value);
    if (!DECIMAL.test(trimmed)) continue;
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) continue;
    numbers.push(numeric);
  }

  return {
    column,
    count,
    min: extreme(numbers, "min"),
    max: extreme(numbers, "max"),
    sum: sumOf(numbers),
    mean: meanOf(numbers),
    median: medianOf(numbers),
    stdev: stdevOf(numbers),
    distinct: distinct.size,
  };
}

function extreme(values: readonly number[], which: "min" | "max"): number | null {
  if (values.length === 0) return null;
  let chosen = values[0]!;
  for (let i = 1; i < values.length; i++) {
    const value = values[i]!;
    if (which === "min" ? value < chosen : value > chosen) chosen = value;
  }
  return canonicalize(chosen);
}

function sumOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const value of values) {
    sum += value;
    if (!Number.isFinite(sum)) return null;
  }
  return canonicalize(sum);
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
  return canonicalize(Math.sqrt(variance));
}

function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let mean = 0;
  for (let i = 0; i < values.length; i++) {
    const numeric = values[i]!;
    const count = i + 1;
    const difference = numeric - mean;
    // 1e308 - -1e308 overflows; fall back to a scaled mix of the two terms.
    mean = Number.isFinite(difference)
      ? mean + difference / count
      : mean * ((count - 1) / count) + numeric / count;
  }
  return canonicalize(mean);
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort(compareNumbers);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return canonicalize(sorted[mid]!);
  return canonicalize(average(sorted[mid - 1]!, sorted[mid]!));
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

function canonicalize(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

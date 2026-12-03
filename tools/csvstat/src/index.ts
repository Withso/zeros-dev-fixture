import { parse } from "csv-parse/sync";

export interface ColumnStats {
  column: string;
  count: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  distinct: number;
}

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Count nonempty cells; compute numeric aggregates over finite decimal values. */
export function analyzeCsv(csv: string): ColumnStats[] {
  const [rawHeaders, ...rows]: string[][] = parse(csv, {
    bom: true,
    record_delimiter: ["\r\n", "\n", "\r"],
    skip_empty_lines: true,
  });

  if (rawHeaders === undefined) {
    throw new Error("CSV file must contain a header row.");
  }

  const headers = rawHeaders.map((header) => header.trim());
  const seenHeaders = new Set<string>();
  for (const [index, header] of headers.entries()) {
    if (header === "") {
      throw new Error(`Column ${index + 1} has an empty header.`);
    }
    if (seenHeaders.has(header)) {
      throw new Error(`Duplicate column name: ${JSON.stringify(header)}.`);
    }
    seenHeaders.add(header);
  }

  return headers.map((column, index) => {
    let count = 0;
    let numericCount = 0;
    let min: number | null = null;
    let max: number | null = null;
    let mean: number | null = null;
    const distinct = new Set<string>();

    for (const row of rows) {
      // csv-parse validates that every row has the same width as the header.
      const value = row[index]!;
      const trimmed = value.trim();
      if (trimmed === "") continue;

      count += 1;
      distinct.add(value);
      if (!DECIMAL.test(trimmed)) continue;

      const numeric = Number(trimmed);
      if (!Number.isFinite(numeric)) continue;

      numericCount += 1;
      min = min === null ? numeric : Math.min(min, numeric);
      max = max === null ? numeric : Math.max(max, numeric);
      if (mean === null) {
        mean = numeric;
      } else {
        // Avoid overflowing a running sum or the difference of opposite extremes.
        const difference: number = numeric - mean;
        mean = Number.isFinite(difference)
          ? mean + difference / numericCount
          : mean * ((numericCount - 1) / numericCount) + numeric / numericCount;
      }
    }

    return { column, count, min, max, mean, distinct: distinct.size };
  });
}

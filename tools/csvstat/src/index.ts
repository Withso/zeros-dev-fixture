import { CsvError, parse } from "csv-parse/sync";

export interface ColumnStats {
  column: string;
  count: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  distinct: number;
}

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const CSV_OPTIONS = {
  bom: true,
  record_delimiter: ["\r\n", "\n", "\r"],
  skip_empty_lines: true,
  relax_quotes: false,
  relax_column_count: false,
};

function lineBreaks(text: string): number {
  return text.match(/\r\n|\r|\n/g)?.length ?? 0;
}

function physicalLine(csv: string, error: CsvError): number {
  if (error.code === "CSV_QUOTE_NOT_CLOSED") return lineBreaks(csv) + 1;

  // The dependency counts CRLF twice inside quotes. On errors only, reparse
  // canonical newlines for location metadata; preserve the original text for
  // values and distinct counting.
  if (csv.includes("\r\n")) {
    try {
      parse(csv.replace(/\r\n|\r/g, "\n"), CSV_OPTIONS);
    } catch (normalizedError: unknown) {
      if (normalizedError instanceof CsvError && typeof normalizedError.lines === "number") {
        return normalizedError.lines;
      }
    }
  }
  return typeof error.lines === "number" ? error.lines : 1;
}

function parseRecords(csv: string): string[][] {
  // csv-parse treats NUL after a closing quote as end of input, accepting junk.
  const nul = csv.indexOf("\0");
  if (nul !== -1) {
    throw new Error(`Invalid CSV at line ${lineBreaks(csv.slice(0, nul)) + 1}: NUL bytes are not allowed.`);
  }

  let headerWidth = 0;
  try {
    return parse(csv, {
      ...CSV_OPTIONS,
      on_record(record) {
        headerWidth ||= record.length;
        return record;
      },
    });
  } catch (error: unknown) {
    if (!(error instanceof CsvError)) throw error;

    const line = physicalLine(csv, error);
    const record = typeof error.records === "number" ? error.records + 1 : 1;
    let field = typeof error.column === "number" ? error.column + 1 : undefined;
    let detail: string;
    switch (error.code) {
      case "INVALID_OPENING_QUOTE":
        detail = 'Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".';
        break;
      case "CSV_INVALID_CLOSING_QUOTE":
      case "CSV_NON_TRIMABLE_CHAR_AFTER_CLOSING_QUOTE":
        detail = "Unexpected character after a closing quote; expected a comma, newline, or end of file.";
        break;
      case "CSV_QUOTE_NOT_CLOSED":
        detail = "Unclosed quoted field at end of file.";
        break;
      case "CSV_RECORD_INCONSISTENT_FIELDS_LENGTH":
        if (!Array.isArray(error.record)) throw error;
        detail = `Expected ${headerWidth} ${headerWidth === 1 ? "column" : "columns"} from the header, found ${error.record.length}.`;
        field = undefined;
        break;
      default:
        throw error;
    }

    const location = `line ${line}, record ${record}${field === undefined ? "" : `, field ${field}`}`;
    throw new Error(`Invalid CSV at ${location}: ${detail}`, { cause: error });
  }
}

/** Count nonempty cells; compute numeric aggregates over finite decimal values. */
export function analyzeCsv(csv: string): ColumnStats[] {
  const [rawHeaders, ...rows] = parseRecords(csv);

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

export const CSV_COLUMNS = ["id", "text", "done", "tags", "due", "createdAt"] as const;

export type CsvColumn = (typeof CSV_COLUMNS)[number];

export interface CsvTodo {
  id: string;
  text: string;
  done: string;
  tags: string;
  due: string;
  createdAt: string;
}

export function formatCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

export function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
          continue;
        }
        inQuotes = false;
        continue;
      }
      field += char;
      continue;
    }
    if (char === '"' && field === "") {
      inQuotes = true;
      continue;
    }
    if (char === ",") {
      row.push(field);
      field = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += char;
  }
  if (inQuotes) throw new Error("unterminated quoted field");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function serializeTodoCsv(rows: CsvTodo[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const row of rows) {
    lines.push(CSV_COLUMNS.map((column) => formatCsvField(row[column])).join(","));
  }
  return `${lines.join("\n")}\n`;
}

export function parseTodoCsv(input: string): CsvTodo[] {
  const rows = parseCsv(input);
  if (rows.length === 0) return [];
  const [header, ...body] = rows;
  if (header.join(",") !== CSV_COLUMNS.join(",")) {
    throw new Error(`unexpected header: ${header.join(",")}`);
  }
  const records = body.filter((record) => !(record.length === 1 && record[0] === ""));
  return records.map((record) => {
    if (record.length !== CSV_COLUMNS.length) {
      throw new Error(`expected ${CSV_COLUMNS.length} fields, got ${record.length}`);
    }
    return {
      id: record[0],
      text: record[1],
      done: record[2],
      tags: record[3],
      due: record[4],
      createdAt: record[5],
    };
  });
}

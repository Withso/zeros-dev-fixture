// Delimiter-separated records with doubled quotes and embedded newlines.
// The delimiter defaults to a comma. A leading UTF-8 BOM is ignored.
// Blank lines between records are skipped. NUL bytes and rows that do not
// match the header width are errors.

const UNEXPECTED_QUOTE =
  'Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".';
const AFTER_QUOTE =
  "Unexpected character after a closing quote; expected a separator, newline, or end of file.";
const UNCLOSED = "Unclosed quoted field at end of file.";

interface Cursor {
  readonly text: string;
  readonly delimiter: string;
  index: number;
  line: number;
}

interface Field {
  value: string;
  terminator: "separator" | "row" | "eof";
  endLine: number;
}

export function parseCsv(csv: string, delimiter = ","): string[][] {
  if (delimiter.length !== 1 || delimiter === '"' || delimiter === "\n" || delimiter === "\r" || delimiter === "\0") {
    throw new Error("Delimiter must be one character other than a quote, newline, or NUL.");
  }

  let text = csv;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const nul = text.indexOf("\0");
  if (nul !== -1) {
    throw new Error(`Invalid CSV at line ${lineNumberAt(text, nul)}: NUL bytes are not allowed.`);
  }

  const cursor: Cursor = { text, delimiter, index: 0, line: 1 };
  const rows: string[][] = [];
  let width: number | undefined;

  while (cursor.index < text.length) {
    skipBlankLines(cursor);
    if (cursor.index >= text.length) break;

    const recordNumber = rows.length + 1;
    const record = parseRecord(cursor, recordNumber);
    if (width === undefined) {
      width = record.fields.length;
    } else if (record.fields.length !== width) {
      const noun = width === 1 ? "column" : "columns";
      throw new Error(
        `Invalid CSV at line ${record.endLine}, record ${recordNumber}: Expected ${width} ${noun} from the header, found ${record.fields.length}.`,
      );
    }
    rows.push(record.fields);
  }

  return rows;
}

function parseRecord(cursor: Cursor, record: number): { fields: string[]; endLine: number } {
  const fields: string[] = [];
  let endLine = cursor.line;
  for (;;) {
    const field = parseField(cursor, record, fields.length + 1);
    fields.push(field.value);
    endLine = field.endLine;
    if (field.terminator !== "separator") return { fields, endLine };
    cursor.index += 1;
  }
}

function parseField(cursor: Cursor, record: number, field: number): Field {
  if (cursor.text[cursor.index] === '"') return parseQuoted(cursor, record, field);
  return parsePlain(cursor, record, field);
}

function parsePlain(cursor: Cursor, record: number, field: number): Field {
  const parts: string[] = [];
  while (cursor.index < cursor.text.length) {
    const ch = cursor.text[cursor.index]!;
    if (ch === '"') throw csvError(cursor.line, record, field, UNEXPECTED_QUOTE);
    if (ch === cursor.delimiter) return { value: parts.join(""), terminator: "separator", endLine: cursor.line };
    const nl = newlineLength(cursor.text, cursor.index);
    if (nl > 0) {
      const endLine = cursor.line;
      cursor.index += nl;
      cursor.line += 1;
      return { value: parts.join(""), terminator: "row", endLine };
    }
    parts.push(ch);
    cursor.index += 1;
  }
  return { value: parts.join(""), terminator: "eof", endLine: cursor.line };
}

function parseQuoted(cursor: Cursor, record: number, field: number): Field {
  cursor.index += 1;
  const parts: string[] = [];
  while (cursor.index < cursor.text.length) {
    const ch = cursor.text[cursor.index]!;
    if (ch === '"') {
      if (cursor.text[cursor.index + 1] === '"') {
        parts.push('"');
        cursor.index += 2;
        continue;
      }
      cursor.index += 1;
      if (cursor.index >= cursor.text.length) {
        return { value: parts.join(""), terminator: "eof", endLine: cursor.line };
      }
      if (cursor.text[cursor.index] === cursor.delimiter) {
        return { value: parts.join(""), terminator: "separator", endLine: cursor.line };
      }
      const nl = newlineLength(cursor.text, cursor.index);
      if (nl > 0) {
        const endLine = cursor.line;
        cursor.index += nl;
        cursor.line += 1;
        return { value: parts.join(""), terminator: "row", endLine };
      }
      throw csvError(cursor.line, record, field, AFTER_QUOTE);
    }

    const nl = newlineLength(cursor.text, cursor.index);
    if (nl > 0) {
      parts.push(cursor.text.slice(cursor.index, cursor.index + nl));
      cursor.index += nl;
      cursor.line += 1;
      continue;
    }
    parts.push(ch);
    cursor.index += 1;
  }
  throw csvError(cursor.line, record, field, UNCLOSED);
}

function skipBlankLines(cursor: Cursor): void {
  for (;;) {
    const nl = newlineLength(cursor.text, cursor.index);
    if (nl === 0) return;
    cursor.index += nl;
    cursor.line += 1;
  }
}

function newlineLength(text: string, index: number): number {
  const ch = text[index];
  if (ch === "\n") return 1;
  if (ch === "\r") return text[index + 1] === "\n" ? 2 : 1;
  return 0;
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  let i = 0;
  while (i < index) {
    const nl = newlineLength(text, i);
    if (nl > 0) {
      line += 1;
      i += nl;
    } else {
      i += 1;
    }
  }
  return line;
}

function csvError(line: number, record: number, field: number | undefined, detail: string): Error {
  const where =
    field === undefined
      ? `line ${line}, record ${record}`
      : `line ${line}, record ${record}, field ${field}`;
  return new Error(`Invalid CSV at ${where}: ${detail}`);
}

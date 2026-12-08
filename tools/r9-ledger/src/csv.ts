import { isRealDate } from "./dates.ts";
import { ImportError } from "./errors.ts";
import { compareEntries } from "./ledger.ts";
import { MAX_POSTINGS } from "./limits.ts";
import { addCents, formatAmount } from "./money.ts";
import { accountIssue, descriptionIssue } from "./text.ts";
import type { Entry, Posting } from "./types.ts";

const HEADER = ["id", "date", "description", "account", "debit", "credit"];

export function formatCsv(rows: string[][]): string {
  const escape = (field: string) =>
    /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
  return rows.map((row) => row.map(escape).join(",")).join("\n");
}

export function postingsToCsv(entries: Entry[]): string {
  const rows = [["id", "date", "description", "account", "debit", "credit"]];
  for (const entry of entries.slice().sort(compareEntries)) {
    for (const posting of entry.postings) {
      rows.push([
        String(entry.id),
        entry.date,
        entry.description,
        posting.account,
        formatAmount(posting.debit),
        formatAmount(posting.credit),
      ]);
    }
  }
  return formatCsv(rows);
}

export interface CsvRecord {
  line: number;
  fields: string[];
}

interface ParsedRow {
  line: number;
  id: number;
  date: string;
  description: string;
  account: string;
  debit: number;
  credit: number;
}

function csvAmount(raw: string): number {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(raw)) {
    throw new Error(`Invalid amount "${raw}". Use a number with at most two decimal places.`);
  }
  const [whole, fraction = ""] = raw.split(".");
  const normalized = `${whole}${fraction.padEnd(2, "0")}`.replace(/^0+/, "") || "0";
  const cents = Number(normalized);
  if (!Number.isSafeInteger(cents) || String(cents) !== normalized) {
    throw new Error(`Invalid amount "${raw}". Use a number with at most two decimal places.`);
  }
  return cents;
}

export function parseCsvRecords(input: string, filename: string): CsvRecord[] {
  const text = input.startsWith("\ufeff") ? input.slice(1) : input;
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let state: "start" | "plain" | "quoted" | "closed" = "start";
  let line = 1;
  let recordLine = 1;
  const fail = (message: string): never => {
    throw new ImportError(`${filename}: line ${line}: ${message}`);
  };
  const endField = () => {
    fields.push(field);
    field = "";
    state = "start";
  };

  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (state === "quoted") {
      if (character === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else state = "closed";
      } else {
        field += character;
        if (character === "\n") line++;
        else if (character === "\r") {
          line++;
          if (text[i + 1] === "\n") {
            field += text[i + 1];
            i++;
          }
        }
      }
      continue;
    }
    if (character === ",") {
      endField();
      continue;
    }
    if (character === "\r" || character === "\n") {
      endField();
      records.push({ line: recordLine, fields });
      fields = [];
      if (character === "\r" && text[i + 1] === "\n") i++;
      line++;
      recordLine = line;
      continue;
    }
    if (state === "closed") fail("unexpected text after a closing quote");
    if (character === '"') {
      if (state !== "start") fail("a quote inside an unquoted field must be escaped in a quoted field");
      state = "quoted";
    } else {
      field += character;
      state = "plain";
    }
  }
  if (state === "quoted") fail("unterminated quoted field");
  if (state !== "start" || fields.length) {
    endField();
    records.push({ line: recordLine, fields });
  }
  return records;
}

function failRow(line: number, filename: string, message: string): never {
  throw new ImportError(`${filename}: line ${line}: ${message}`);
}

function parseDataRow(record: CsvRecord, filename: string): ParsedRow {
  if (record.fields.length !== HEADER.length) {
    failRow(record.line, filename, `expected ${HEADER.length} columns.`);
  }
  const [idRaw, dateRaw, description, account, debitRaw, creditRaw] = record.fields;
  if (!/^[1-9]\d*$/.test(idRaw) || !Number.isSafeInteger(Number(idRaw)) || String(Number(idRaw)) !== idRaw) {
    failRow(record.line, filename, `Invalid id "${idRaw}". Use a positive integer.`);
  }
  if (!isRealDate(dateRaw)) {
    const shape = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? "That calendar date does not exist." : "Use YYYY-MM-DD.";
    failRow(record.line, filename, `Invalid date "${dateRaw}". ${shape}`);
  }
  const descriptionProblem = descriptionIssue(description, "Description");
  if (descriptionProblem) failRow(record.line, filename, `${descriptionProblem}.`);
  const accountProblem = accountIssue(account, "Account");
  if (accountProblem) failRow(record.line, filename, `${accountProblem}.`);
  let debit = 0;
  let credit = 0;
  try {
    debit = csvAmount(debitRaw);
  } catch (error) {
    failRow(record.line, filename, (error as Error).message);
  }
  try {
    credit = csvAmount(creditRaw);
  } catch (error) {
    failRow(record.line, filename, (error as Error).message);
  }
  if ((debit === 0) === (credit === 0)) {
    failRow(record.line, filename, "A posting must be either a debit or a credit.");
  }
  return { line: record.line, id: Number(idRaw), date: dateRaw, description, account, debit, credit };
}

export function parseImportedEntries(input: string, filename: string): Entry[] {
  const records = parseCsvRecords(input, filename);
  if (records.length === 0) {
    throw new ImportError(`${filename}: line 1: header must be ${HEADER.join(",")}.`);
  }
  const header = records[0];
  if (header.fields.length !== HEADER.length || header.fields.some((field, index) => field !== HEADER[index])) {
    throw new ImportError(`${filename}: line ${header.line}: header must be ${HEADER.join(",")}.`);
  }
  const entries: Entry[] = [];
  let group: ParsedRow[] = [];
  const seen = new Set<number>();

  const close = () => {
    if (group.length === 0) return;
    const first = group[0];
    const last = group[group.length - 1];
    if (group.length > MAX_POSTINGS) {
      failRow(last.line, filename, `An entry can have at most ${MAX_POSTINGS} postings.`);
    }
    let debit = 0;
    let credit = 0;
    for (const row of group) {
      if (row.date !== first.date) {
        failRow(row.line, filename, `Date "${row.date}" does not match ${first.date} from line ${first.line}.`);
      }
      if (row.description !== first.description) {
        failRow(row.line, filename, `Description does not match line ${first.line}.`);
      }
      debit = addCents(debit, row.debit);
      credit = addCents(credit, row.credit);
    }
    if (debit !== credit) {
      failRow(last.line, filename, `Debits (${formatAmount(debit)}) must equal credits (${formatAmount(credit)}).`);
    }
    if (group.length < 2) {
      failRow(first.line, filename, "An entry needs at least two postings.");
    }
    const postings: Posting[] = group.map((row) => ({ account: row.account, debit: row.debit, credit: row.credit }));
    entries.push({ id: first.id, date: first.date, description: first.description, postings });
    seen.add(first.id);
    group = [];
  };

  for (const record of records.slice(1)) {
    const row = parseDataRow(record, filename);
    if (group.length > 0 && row.id !== group[0].id) close();
    if (group.length === 0 && seen.has(row.id)) {
      failRow(row.line, filename, `id ${row.id} already ended.`);
    }
    group.push(row);
  }
  close();
  return entries;
}

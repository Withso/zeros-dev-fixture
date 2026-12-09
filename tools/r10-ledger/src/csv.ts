import { isRealDate } from "./dates.ts";
import { ImportError } from "./errors.ts";
import { compareEntries } from "./ledger.ts";
import { MAX_POSTINGS } from "./limits.ts";
import { addCents, formatAmount } from "./money.ts";
import { parseAccount, parseDescription } from "./text.ts";
import type { Entry, Posting } from "./types.ts";

const HEADER = ["id", "date", "description", "account", "debit", "credit"];

export interface ImportedEntry {
  date: string;
  description: string;
  postings: Posting[];
}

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

interface CsvRecord {
  line: number;
  fields: string[];
}

interface Problem {
  line: number;
  message: string;
}

interface ParsedRow {
  line: number;
  id: string;
  date: string;
  description: string;
  account: string;
  debit: number;
  credit: number;
  ok: boolean;
  dateOk: boolean;
  descriptionOk: boolean;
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

function parseCsvRecords(input: string, filename: string): CsvRecord[] {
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

function parseDataRow(record: CsvRecord, problems: Problem[]): ParsedRow | undefined {
  if (record.fields.length !== HEADER.length) {
    problems.push({ line: record.line, message: `expected ${HEADER.length} columns.` });
    return undefined;
  }
  const [idRaw, dateRaw, descriptionRaw, accountRaw, debitRaw, creditRaw] = record.fields;
  let ok = true;
  const reject = (message: string) => {
    problems.push({ line: record.line, message });
    ok = false;
  };
  let id = "";
  if (!/^[1-9]\d*$/.test(idRaw)) reject(`Invalid id "${idRaw}". Use a positive integer.`);
  else {
    const parsed = Number(idRaw);
    if (!Number.isSafeInteger(parsed) || String(parsed) !== idRaw) {
      reject(`Invalid id "${idRaw}". Use a positive integer.`);
    } else id = idRaw;
  }
  let date = "";
  let dateOk = false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) reject(`Invalid date "${dateRaw}". Use YYYY-MM-DD.`);
  else if (!isRealDate(dateRaw)) reject(`Invalid date "${dateRaw}". That calendar date does not exist.`);
  else {
    date = dateRaw;
    dateOk = true;
  }
  let description = "";
  let descriptionOk = false;
  try {
    description = parseDescription(descriptionRaw);
    descriptionOk = true;
  } catch (error) {
    reject((error as Error).message);
  }
  let account = "";
  try {
    account = parseAccount(accountRaw);
  } catch (error) {
    reject((error as Error).message);
  }
  let debit = 0;
  let credit = 0;
  try {
    debit = csvAmount(debitRaw);
  } catch (error) {
    reject((error as Error).message);
  }
  try {
    credit = csvAmount(creditRaw);
  } catch (error) {
    reject((error as Error).message);
  }
  if (ok && (debit === 0) === (credit === 0)) {
    reject("A posting must be either a debit or a credit.");
  }
  if (id === "") return undefined;
  return { line: record.line, id, date, description, account, debit, credit, ok, dateOk, descriptionOk };
}

function finishGroup(group: ParsedRow[], broken: boolean, problems: Problem[], entries: ImportedEntry[]): void {
  if (group.length === 0 || broken) return;
  const last = group[group.length - 1];
  if (group.length < 2) {
    problems.push({ line: group[0].line, message: "An entry needs at least two postings." });
    return;
  }
  let debit = 0;
  let credit = 0;
  try {
    for (const row of group) {
      debit = addCents(debit, row.debit);
      credit = addCents(credit, row.credit);
    }
  } catch {
    problems.push({ line: last.line, message: "Amount overflow." });
    return;
  }
  if (debit !== credit) {
    problems.push({
      line: last.line,
      message: `Debits (${formatAmount(debit)}) must equal credits (${formatAmount(credit)}).`,
    });
    return;
  }
  entries.push({
    date: group[0].date,
    description: group[0].description,
    postings: group.map((row) => ({ account: row.account, debit: row.debit, credit: row.credit })),
  });
}

export function parseImportedEntries(input: string, filename: string): ImportedEntry[] {
  const records = parseCsvRecords(input, filename);
  if (records.length === 0 || records[0].fields.join(",") === "") {
    throw new ImportError(`${filename}: line 1: header must be ${HEADER.join(",")}.`);
  }
  const header = records[0];
  if (header.fields.length !== HEADER.length || header.fields.some((field, index) => field !== HEADER[index])) {
    throw new ImportError(`${filename}: line ${header.line}: header must be ${HEADER.join(",")}.`);
  }
  const problems: Problem[] = [];
  const entries: ImportedEntry[] = [];
  const finished = new Map<string, number>();
  let group: ParsedRow[] = [];
  let broken = false;
  let gap = false;

  const close = () => {
    if (group.length > 0) finished.set(group[0].id, group[group.length - 1].line);
    finishGroup(group, broken, problems, entries);
    group = [];
    broken = false;
  };

  for (const record of records.slice(1)) {
    const row = parseDataRow(record, problems);
    if (row === undefined) {
      gap = true;
      continue;
    }
    if (gap) {
      if (group.length > 0 && row.id === group[0].id) broken = true;
      else close();
      gap = false;
    }
    if (group.length > 0 && row.id !== group[0].id) close();
    if (group.length === 0 && finished.has(row.id)) {
      problems.push({ line: row.line, message: `id ${row.id} already ended on line ${finished.get(row.id)}.` });
      broken = true;
    }
    if (group.length > 0 && row.id === group[0].id) {
      if (row.dateOk && group[0].dateOk && row.date !== group[0].date) {
        problems.push({ line: row.line, message: `Date "${row.date}" does not match ${group[0].date} from line ${group[0].line}.` });
        broken = true;
      }
      if (row.descriptionOk && group[0].descriptionOk && row.description !== group[0].description) {
        problems.push({ line: row.line, message: `Description does not match line ${group[0].line}.` });
        broken = true;
      }
      if (group.length >= MAX_POSTINGS) {
        problems.push({ line: row.line, message: `An entry can have at most ${MAX_POSTINGS} postings.` });
        broken = true;
      }
    }
    if (!row.ok) broken = true;
    group.push(row);
  }
  close();
  if (problems.length > 0) {
    problems.sort((left, right) => left.line - right.line);
    throw new ImportError(problems.map((problem) => `${filename}: line ${problem.line}: ${problem.message}`).join("\n"));
  }
  return entries;
}

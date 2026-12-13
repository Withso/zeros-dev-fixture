import { parseCsvRecords } from "./csv.ts";
import { ImportError } from "./errors.ts";
import { isRealDate } from "./dates.ts";
import { formatAmount } from "./money.ts";
import { renderTable } from "./format.ts";
import { descriptionIssue } from "./text.ts";
import type { Entry } from "./types.ts";

export interface LedgerLine {
  id: number;
  date: string;
  description: string;
  amount: number;
}

export interface StatementLine {
  line: number;
  date: string;
  description: string;
  amount: number;
}

export interface ReconcileResult {
  matched: number;
  unmatchedLedger: LedgerLine[];
  unmatchedStatement: StatementLine[];
}

function signedAmount(raw: string): number {
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(raw)) {
    throw new Error(`Invalid amount "${raw}". Use a non-zero number with at most two decimal places.`);
  }
  const negative = raw.startsWith("-");
  const body = negative ? raw.slice(1) : raw;
  const [whole, fraction = ""] = body.split(".");
  const normalized = `${whole}${fraction.padEnd(2, "0")}`.replace(/^0+/, "") || "0";
  const cents = Number(normalized);
  if (!Number.isSafeInteger(cents) || String(cents) !== normalized || cents === 0) {
    throw new Error(`Invalid amount "${raw}". Use a non-zero number with at most two decimal places.`);
  }
  return negative ? -cents : cents;
}

function fail(filename: string, line: number, message: string): never {
  throw new ImportError(`${filename}: line ${line}: ${message}`);
}

const HEADER = ["date", "description", "amount"];

export function parseStatement(input: string, filename: string): StatementLine[] {
  const records = parseCsvRecords(input, filename);
  if (records.length === 0) fail(filename, 1, `header must be ${HEADER.join(",")}.`);
  const header = records[0];
  if (header.fields.length !== HEADER.length || header.fields.some((field, index) => field !== HEADER[index])) {
    fail(filename, header.line, `header must be ${HEADER.join(",")}.`);
  }
  return records.slice(1).map((record) => {
    if (record.fields.length !== HEADER.length) fail(filename, record.line, `expected ${HEADER.length} columns.`);
    const [date, description, amountRaw] = record.fields;
    if (!isRealDate(date)) {
      const shape = /^\d{4}-\d{2}-\d{2}$/.test(date) ? "That calendar date does not exist." : "Use YYYY-MM-DD.";
      fail(filename, record.line, `Invalid date "${date}". ${shape}`);
    }
    const descriptionProblem = descriptionIssue(description, "Description");
    if (descriptionProblem) fail(filename, record.line, `${descriptionProblem}.`);
    let amount = 0;
    try {
      amount = signedAmount(amountRaw);
    } catch (error) {
      fail(filename, record.line, (error as Error).message);
    }
    return { line: record.line, date, description, amount };
  });
}

export function ledgerLines(entries: Entry[], account: string, from?: string, to?: string): LedgerLine[] {
  const lines: LedgerLine[] = [];
  const ordered = entries.slice().sort((left, right) => {
    if (left.date < right.date) return -1;
    if (left.date > right.date) return 1;
    return left.id - right.id;
  });
  for (const entry of ordered) {
    if (from !== undefined && entry.date < from) continue;
    if (to !== undefined && entry.date > to) continue;
    for (const posting of entry.postings) {
      if (posting.account !== account) continue;
      const amount = posting.debit > 0 ? posting.debit : -posting.credit;
      lines.push({ id: entry.id, date: entry.date, description: entry.description, amount });
    }
  }
  return lines;
}

export function matchLines(ledger: LedgerLine[], statement: StatementLine[]): ReconcileResult {
  const unused = statement.map((row) => ({ row, used: false }));
  const unmatchedLedger: LedgerLine[] = [];
  let matched = 0;
  for (const item of ledger) {
    const found = unused.find((candidate) =>
      !candidate.used && candidate.row.date === item.date && candidate.row.amount === item.amount,
    );
    if (found === undefined) unmatchedLedger.push(item);
    else {
      found.used = true;
      matched += 1;
    }
  }
  return {
    matched,
    unmatchedLedger,
    unmatchedStatement: unused.filter((candidate) => !candidate.used).map((candidate) => candidate.row),
  };
}

function formatSigned(amount: number): string {
  if (amount > 0) return `${formatAmount(amount)} DR`;
  if (amount < 0) return `${formatAmount(-amount)} CR`;
  return formatAmount(0);
}

export function formatReconcile(result: ReconcileResult): string {
  const noun = result.matched === 1 ? "line" : "lines";
  if (result.unmatchedLedger.length === 0 && result.unmatchedStatement.length === 0) {
    return `Reconciled ${result.matched} ${noun}. No unmatched entries.`;
  }
  const sections = [`Reconciled ${result.matched} ${noun}.`];
  if (result.unmatchedLedger.length === 0) sections.push("Unmatched ledger: none.");
  else {
    sections.push("Unmatched ledger");
    sections.push(renderTable(
      ["ID", "Date", "Amount", "Description"],
      result.unmatchedLedger.map((line) => [String(line.id), line.date, formatSigned(line.amount), line.description]),
      ["left", "left", "right", "left"],
    ));
  }
  if (result.unmatchedStatement.length === 0) sections.push("Unmatched statement: none.");
  else {
    sections.push("Unmatched statement");
    sections.push(renderTable(
      ["Line", "Date", "Amount", "Description"],
      result.unmatchedStatement.map((line) => [String(line.line), line.date, formatSigned(line.amount), line.description]),
      ["left", "left", "right", "left"],
    ));
  }
  return sections.join("\n");
}

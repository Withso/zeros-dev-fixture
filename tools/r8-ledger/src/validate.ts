import { UsageError } from "./errors.ts";

export const MAX_DESCRIPTION = 200;
export const MAX_ACCOUNT = 80;
export const MAX_POSTINGS = 20;

const CONTROL = /[\u0000-\u001F\u007F\u2028\u2029]/;

export function isRealDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

export function parseDay(raw: string): number {
  if (!/^(?:[1-9]|[12]\d|3[01])$/.test(raw)) {
    throw new UsageError(`Invalid day "${raw}". Use a day from 1 to 31.`);
  }
  return Number(raw);
}

export function parseDate(raw: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new UsageError(`Invalid date "${raw}". Use YYYY-MM-DD.`);
  }
  if (!isRealDate(raw)) {
    throw new UsageError(`Invalid date "${raw}". That calendar date does not exist.`);
  }
  return raw;
}

export function isRealMonth(raw: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(raw);
}

export function parseMonth(raw: string): string {
  if (!isRealMonth(raw)) throw new UsageError(`Invalid month "${raw}". Use YYYY-MM.`);
  return raw;
}

export function textIssue(value: unknown, label: string, max: number): string | null {
  if (typeof value !== "string") return `${label} must be a string`;
  if (value.length === 0 || value !== value.trim()) {
    return `${label} must be non-empty and have no surrounding whitespace`;
  }
  if (CONTROL.test(value)) return `${label} cannot contain control characters`;
  if (value.length > max) return `${label} must be at most ${max} characters`;
  return null;
}

export function accountIssue(value: unknown, label: string): string | null {
  const issue = textIssue(value, label, MAX_ACCOUNT);
  if (issue) return issue;
  const account = value as string;
  if (!/[\p{L}\p{N}]/u.test(account)) return `${label} must contain a letter or digit`;
  if (account.split(":").some((part) => part.trim() === "")) {
    return `${label} must not have empty segments`;
  }
  return null;
}

export function parseDescription(raw: string): string {
  const description = typeof raw === "string" ? raw.trim() : "";
  if (!description) throw new UsageError("Description is required.");
  if (CONTROL.test(description)) throw new UsageError("Description cannot contain control characters.");
  if (description.length > MAX_DESCRIPTION) {
    throw new UsageError(`Description must be at most ${MAX_DESCRIPTION} characters.`);
  }
  return description;
}

export function parseAccount(raw: string): string {
  const account = typeof raw === "string" ? raw.trim() : "";
  if (!account) throw new UsageError("Account is required.");
  const issue = accountIssue(account, "Account");
  if (!issue) return account;
  if (issue.includes("control characters")) throw new UsageError("Account cannot contain control characters.");
  if (issue.includes("at most")) throw new UsageError(`Account must be at most ${MAX_ACCOUNT} characters.`);
  if (issue.includes("letter or digit")) throw new UsageError("Account must contain a letter or digit.");
  throw new UsageError("Account must not have empty segments.");
}

export function parseStorePath(raw: string, label: string): string {
  if (typeof raw !== "string") throw new UsageError(`${label} requires a path.`);
  const path = raw.trim();
  if (path === "" || path.startsWith("--")) throw new UsageError(`${label} requires a path.`);
  if (CONTROL.test(path)) throw new UsageError(`${label} cannot contain control characters.`);
  return path;
}

export function assertPostingCount(count: number): void {
  if (count < 2) throw new UsageError("An entry needs at least two postings.");
  if (count > MAX_POSTINGS) throw new UsageError(`An entry can have at most ${MAX_POSTINGS} postings.`);
}

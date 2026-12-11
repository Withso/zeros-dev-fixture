import { UsageError } from "../errors.ts";

export function isRealDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  // Date.UTC maps years 0–99 onto 1900–1999. setUTCFullYear pins the calendar year
  // so 0099-01-01 is not read as 1999, and an impossible day still overflows.
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCFullYear(year, month - 1, day);
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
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

export function parseDay(raw: string): number {
  if (!/^(?:[1-9]|[12]\d|3[01])$/.test(raw)) {
    throw new UsageError(`Invalid day "${raw}". Use a day from 1 to 31.`);
  }
  return Number(raw);
}

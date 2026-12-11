import { UsageError } from "./errors.ts";

export function isRealDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  const utc = new Date(Date.UTC(year, month - 1, day));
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

export function monthEnd(month: string): string {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const day = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, "0")}`;
}

export function nextMonthStart(month: string): string {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const next = new Date(Date.UTC(year, monthNumber, 1));
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, "0");
  const d = String(next.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

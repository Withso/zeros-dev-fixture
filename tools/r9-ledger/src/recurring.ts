import type { Recurring } from "./types.ts";

export function addDays(iso: string, days: number): string {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const nextYear = String(utc.getUTCFullYear()).padStart(4, "0");
  const nextMonth = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const nextDay = String(utc.getUTCDate()).padStart(2, "0");
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

export function monthDate(month: string, day: number): string {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const used = Math.min(day, lastDay);
  return `${month}-${String(used).padStart(2, "0")}`;
}

export function occurrences(template: Pick<Recurring, "frequency" | "start">, until: string): string[] {
  if (template.start > until) return [];
  if (template.frequency === "weekly") {
    const dates: string[] = [];
    let cursor = template.start;
    while (cursor <= until) {
      dates.push(cursor);
      const next = addDays(cursor, 7);
      if (next <= cursor) break;
      cursor = next;
    }
    return dates;
  }
  const day = Number(template.start.slice(8, 10));
  let year = Number(template.start.slice(0, 4));
  let month = Number(template.start.slice(5, 7));
  const dates: string[] = [];
  while (year <= 9999) {
    const stamp = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
    const date = monthDate(stamp, day);
    if (date > until) break;
    if (date >= template.start) dates.push(date);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return dates;
}

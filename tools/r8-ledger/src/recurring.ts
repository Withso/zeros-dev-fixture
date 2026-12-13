// The day is clamped to the last real day of the month, so day 31 in February still posts.
export function recurringDate(month: string, day: number): string {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const used = Math.min(day, lastDay);
  return `${month}-${String(used).padStart(2, "0")}`;
}

import { compareEntries } from "./ledger.ts";
import { formatAmount } from "./money.ts";
import type { Entry } from "./types.ts";

export { parseImportedEntries, type ImportedEntry } from "./csv/import.ts";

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

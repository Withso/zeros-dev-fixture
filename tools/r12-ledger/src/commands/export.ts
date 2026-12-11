import { postingsToCsv } from "../csv.ts";
import { parseExportMonth } from "../input/options.ts";
import { entriesInMonth } from "../ledger.ts";
import { load } from "../store.ts";

export function exportCommand(args: string[], path: string): string {
  const month = parseExportMonth(args);
  const entries = load(path).entries;
  return postingsToCsv(month === undefined ? entries : entriesInMonth(entries, month));
}

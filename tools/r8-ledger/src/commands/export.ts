import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { postingsToCsv } from "../csv.ts";
import { entriesInMonth } from "../ledger.ts";
import { load } from "../store.ts";
import { parseMonth } from "../validate.ts";

export function exportCommand(args: string[], path: string): string {
  let month: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--month" || arg.startsWith("--month=")) {
      const { value, next } = optionValue(args, i, "--month", "--month requires YYYY-MM.");
      if (month !== undefined) throw new UsageError("--month may only be given once.");
      month = parseMonth(value);
      i = next;
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  const entries = load(path).entries;
  return postingsToCsv(month === undefined ? entries : entriesInMonth(entries, month));
}

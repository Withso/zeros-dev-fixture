import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { formatBalance } from "../format.ts";
import { trialBalance } from "../ledger.ts";
import { load } from "../store.ts";
import { parseDate } from "../dates.ts";

export function balanceCommand(args: string[], path: string): string {
  let asOf: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--as-of" || arg.startsWith("--as-of=")) {
      const { value, next } = optionValue(args, i, "--as-of", "--as-of requires YYYY-MM-DD.");
      if (asOf !== undefined) throw new UsageError("--as-of may only be given once.");
      asOf = parseDate(value);
      i = next;
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  const data = load(path);
  const trial = trialBalance(data.entries, asOf, data.closedPeriods);
  const empty = asOf === undefined ? "No entries." : `No entries on or before ${asOf}.`;
  return formatBalance(trial, empty);
}

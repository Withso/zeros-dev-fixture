import { optionValue } from "../args.ts";
import { assertNativeOrRates, ratesFromArg, takeOption } from "../currency.ts";
import { UsageError } from "../errors.ts";
import { formatBalance } from "../format.ts";
import { entriesInTrial, trialBalance } from "../ledger.ts";
import { load } from "../store.ts";
import { parseDate } from "../dates.ts";

export function balanceCommand(args: string[], path: string): string {
  const ratesArg = takeOption(args, "--rates", "--rates requires a path.");
  let asOf: string | undefined;
  for (let i = 0; i < ratesArg.rest.length; i++) {
    const arg = ratesArg.rest[i];
    if (arg === "--as-of" || arg.startsWith("--as-of=")) {
      const { value, next } = optionValue(ratesArg.rest, i, "--as-of", "--as-of requires YYYY-MM-DD.");
      if (asOf !== undefined) throw new UsageError("--as-of may only be given once.");
      asOf = parseDate(value);
      i = next;
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  const rates = ratesFromArg(ratesArg.value);
  const data = load(path);
  assertNativeOrRates(entriesInTrial(data.entries, asOf, data.closedPeriods), rates);
  const trial = trialBalance(data.entries, asOf, data.closedPeriods, rates);
  const empty = asOf === undefined ? "No entries." : `No entries on or before ${asOf}.`;
  const body = formatBalance(trial, empty);
  if (rates === undefined || body.startsWith("No entries")) return body;
  return `Balance in ${rates.base}\n${body}`;
}

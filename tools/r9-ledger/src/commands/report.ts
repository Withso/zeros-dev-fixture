import { optionValue } from "../args.ts";
import { assertNativeOrRates, postingsInBase, ratesFromArg, takeOption } from "../currency.ts";
import { UsageError } from "../errors.ts";
import { formatReport } from "../format.ts";
import { entriesInMonth } from "../ledger.ts";
import { load } from "../store.ts";
import { hasTags, takeTags } from "../tags.ts";
import { parseMonth } from "../dates.ts";

export function reportCommand(args: string[], path: string): string {
  const tagged = takeTags(args);
  const ratesArg = takeOption(tagged.rest, "--rates", "--rates requires a path.");
  const month = parseReportMonth(ratesArg.rest);
  const rates = ratesFromArg(ratesArg.value);
  const data = load(path);
  const pool = tagged.tags.length === 0
    ? data.entries
    : data.entries.filter((entry) => hasTags(entry, tagged.tags));
  const selected = entriesInMonth(pool, month);
  assertNativeOrRates(selected, rates);
  const entries = rates === undefined
    ? pool
    : pool.map((entry) => (
      entry.date.slice(0, 7) === month ? { ...entry, postings: postingsInBase(entry, rates) } : entry
    ));
  return formatReport(month, entries, selected.length > 0 ? rates?.base : undefined, tagged.tags);
}

function parseReportMonth(args: string[]): string {
  let month: string | undefined;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--month" || arg.startsWith("--month=")) {
      const { value, next } = optionValue(args, i, "--month", "--month requires YYYY-MM.");
      if (month !== undefined) throw new UsageError("--month may only be given once.");
      month = parseMonth(value);
      i = next;
    } else if (arg.startsWith("--")) {
      throw new UsageError(`Unexpected argument "${arg}".`);
    } else {
      positionals.push(arg);
    }
  }
  if (positionals.length > 1 || (positionals.length === 1 && month !== undefined)) {
    throw new UsageError("report takes a single month (YYYY-MM).");
  }
  if (positionals.length === 1) month = parseMonth(positionals[0]);
  if (month === undefined) throw new UsageError("report requires a month (YYYY-MM).");
  return month;
}

import { optionValue } from "../args.ts";
import { assertNativeOrRates, ratesFromArg, takeOption } from "../currency.ts";
import { UsageError } from "../errors.ts";
import { formatBalance } from "../format.ts";
import { entriesInTrial, trialBalance } from "../ledger.ts";
import { load } from "../store.ts";
import { hasTags, tagPhrase, takeTags } from "../tags.ts";
import { parseDate } from "../dates.ts";

export function balanceCommand(args: string[], path: string): string {
  const tagged = takeTags(args);
  const ratesArg = takeOption(tagged.rest, "--rates", "--rates requires a path.");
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
  const taggedEntries = tagged.tags.length === 0
    ? data.entries
    : data.entries.filter((entry) => hasTags(entry, tagged.tags));
  const closed = tagged.tags.length === 0 ? data.closedPeriods : undefined;
  assertNativeOrRates(entriesInTrial(taggedEntries, asOf, closed), rates);
  const trial = trialBalance(taggedEntries, asOf, closed, rates);
  const phrase = tagPhrase(tagged.tags);
  const empty = asOf === undefined ? `No entries${phrase}.` : `No entries${phrase} on or before ${asOf}.`;
  const body = formatBalance(trial, empty);
  if (body.startsWith("No entries")) return body;
  const heading = [
    rates === undefined ? undefined : `Balance in ${rates.base}`,
    tagged.tags.length === 0 ? undefined : `Tagged ${tagged.tags.join(" and ")}`,
  ].filter((line) => line !== undefined);
  return heading.length === 0 ? body : `${heading.join("\n")}\n${body}`;
}

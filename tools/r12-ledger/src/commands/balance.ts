import { formatBalance } from "../format.ts";
import { parseAsOf } from "../input/options.ts";
import { trialBalance } from "../ledger.ts";
import { load } from "../store.ts";
import { hasTags, tagPhrase, takeTags } from "../tags.ts";

export function balanceCommand(args: string[], path: string): string {
  const tagged = takeTags(args);
  const asOf = parseAsOf(tagged.rest);
  const data = load(path);
  const entries = tagged.tags.length === 0
    ? data.entries
    : data.entries.filter((entry) => hasTags(entry, tagged.tags));
  const phrase = tagPhrase(tagged.tags);
  const empty = asOf === undefined ? `No entries${phrase}.` : `No entries${phrase} on or before ${asOf}.`;
  const body = formatBalance(trialBalance(entries, asOf), empty);
  if (tagged.tags.length === 0 || body.startsWith("No entries")) return body;
  return `Tagged ${tagged.tags.join(" and ")}\n${body}`;
}

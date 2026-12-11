import { parseStatsArgs } from "../input/stats.ts";
import { accountStats, formatStats, formatStatsJson } from "../stats.ts";
import { load } from "../store.ts";
import { hasTags, takeTags } from "../tags.ts";

export function statsCommand(args: string[], path: string): string {
  const tagged = takeTags(args);
  const query = parseStatsArgs(tagged.rest);
  const entries = load(path).entries.filter((entry) => hasTags(entry, tagged.tags));
  const rows = accountStats(entries, query.from, query.to);
  const body = query.json
    ? formatStatsJson(rows, query.from, query.to, tagged.tags)
    : formatStats(rows, query.from, query.to, tagged.tags);
  if (query.json || tagged.tags.length === 0 || body.startsWith("No entries")) return body;
  return `Tagged ${tagged.tags.join(" and ")}\n${body}`;
}

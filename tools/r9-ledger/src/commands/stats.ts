import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { parseDate } from "../dates.ts";
import { accountStats, formatStats, formatStatsJson } from "../stats.ts";
import { hasTags, takeTags } from "../tags.ts";
import { load } from "../store.ts";

export function statsCommand(args: string[], path: string): string {
  const tagged = takeTags(args);
  args = tagged.rest;
  let from: string | undefined;
  let to: string | undefined;
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") {
      if (json) throw new UsageError("--json may only be given once.");
      json = true;
    } else if (arg === "--from" || arg.startsWith("--from=")) {
      const { value, next } = optionValue(args, i, "--from", "--from requires YYYY-MM-DD.");
      if (from !== undefined) throw new UsageError("--from may only be given once.");
      from = parseDate(value);
      i = next;
    } else if (arg === "--to" || arg.startsWith("--to=")) {
      const { value, next } = optionValue(args, i, "--to", "--to requires YYYY-MM-DD.");
      if (to !== undefined) throw new UsageError("--to may only be given once.");
      to = parseDate(value);
      i = next;
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  if (from !== undefined && to !== undefined && from > to) {
    throw new UsageError("--from cannot be after --to.");
  }
  const entries = load(path).entries.filter((entry) => hasTags(entry, tagged.tags));
  const rows = accountStats(entries, from, to);
  const body = json ? formatStatsJson(rows, from, to, tagged.tags) : formatStats(rows, from, to, tagged.tags);
  if (json || tagged.tags.length === 0 || body.startsWith("No entries")) return body;
  return `Tagged ${tagged.tags.join(" and ")}\n${body}`;
}

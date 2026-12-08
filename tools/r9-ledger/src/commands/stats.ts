import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { parseDate } from "../dates.ts";
import { accountStats, formatStats, formatStatsJson } from "../stats.ts";
import { load } from "../store.ts";

export function statsCommand(args: string[], path: string): string {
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
  const rows = accountStats(load(path).entries, from, to);
  return json ? formatStatsJson(rows, from, to) : formatStats(rows, from, to);
}

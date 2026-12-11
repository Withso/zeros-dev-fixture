import { parseStatsArgs } from "../input/stats.ts";
import { accountStats, formatStats, formatStatsJson } from "../stats.ts";
import { load } from "../store.ts";

export function statsCommand(args: string[], path: string): string {
  const query = parseStatsArgs(args);
  const rows = accountStats(load(path).entries, query.from, query.to);
  return query.json ? formatStatsJson(rows, query.from, query.to) : formatStats(rows, query.from, query.to);
}

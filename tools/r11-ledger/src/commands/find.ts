import { formatFind } from "../format.ts";
import { parseFindArgs } from "../input/find.ts";
import { matchingEntries } from "../ledger.ts";
import { load } from "../store.ts";

export function findCommand(args: string[], path: string): string {
  const query = parseFindArgs(args);
  const entries = matchingEntries(load(path).entries, query.text, {
    account: query.account,
    month: query.month,
  });
  if (entries.length === 0) return "No matching entries.";
  return formatFind(entries, query.account);
}

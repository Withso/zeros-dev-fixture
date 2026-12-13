import { formatAccountStatement } from "../format.ts";
import { parseAccountArgs } from "../input/account.ts";
import { accountStatement } from "../ledger.ts";
import { load } from "../store.ts";

function emptyMessage(account: string, from?: string, to?: string): string {
  if (from !== undefined && to !== undefined) return `No postings for ${account} from ${from} to ${to}.`;
  if (from !== undefined) return `No postings for ${account} from ${from}.`;
  if (to !== undefined) return `No postings for ${account} to ${to}.`;
  return `No postings for ${account}.`;
}

export function accountCommand(args: string[], path: string): string {
  const query = parseAccountArgs(args);
  const lines = accountStatement(load(path).entries, query.account, { from: query.from, to: query.to });
  if (lines.length === 0) return emptyMessage(query.account, query.from, query.to);
  return formatAccountStatement(query.account, lines);
}

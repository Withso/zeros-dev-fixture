import { optionValue } from "../args.ts";
import { parseDate } from "../dates.ts";
import { UsageError } from "../errors.ts";
import { formatAccountStatement } from "../format.ts";
import { accountStatement } from "../ledger.ts";
import { load } from "../store.ts";
import { parseAccount } from "../text.ts";

export interface AccountQuery {
  account: string;
  from?: string;
  to?: string;
}

export function parseAccountArgs(args: string[]): AccountQuery {
  let account: string | undefined;
  let from: string | undefined;
  let to: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--from" || arg.startsWith("--from=")) {
      const { value, next } = optionValue(args, i, "--from", "--from requires YYYY-MM-DD.");
      if (from !== undefined) throw new UsageError("--from may only be given once.");
      from = parseDate(value);
      i = next;
    } else if (arg === "--to" || arg.startsWith("--to=")) {
      const { value, next } = optionValue(args, i, "--to", "--to requires YYYY-MM-DD.");
      if (to !== undefined) throw new UsageError("--to may only be given once.");
      to = parseDate(value);
      i = next;
    } else if (arg.startsWith("--")) {
      throw new UsageError(`Unexpected argument "${arg}".`);
    } else if (account !== undefined) {
      throw new UsageError("account takes a single account name.");
    } else {
      account = parseAccount(arg);
    }
  }
  if (account === undefined) throw new UsageError("account requires an account name.");
  if (from !== undefined && to !== undefined && from > to) {
    throw new UsageError("--from must be on or before --to.");
  }
  return { account, from, to };
}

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

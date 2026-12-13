import { optionValue } from "../args.ts";
import { parseMonth } from "../dates.ts";
import { UsageError } from "../errors.ts";
import { formatFind } from "../format.ts";
import { matchingEntries } from "../ledger.ts";
import { load } from "../store.ts";
import { CONTROL, parseAccount } from "../text.ts";

export interface FindQuery {
  text: string;
  account?: string;
  month?: string;
}

function parseQuery(raw: string): string {
  const query = raw.trim();
  if (!query) throw new UsageError("find requires search text.");
  if (CONTROL.test(query)) throw new UsageError("Search text cannot contain control characters.");
  if (query.length > 200) throw new UsageError("Search text must be at most 200 characters.");
  return query;
}

export function parseFindArgs(args: string[]): FindQuery {
  let account: string | undefined;
  let month: string | undefined;
  const words: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--account" || arg.startsWith("--account=")) {
      const { value, next } = optionValue(args, i, "--account", "--account requires a name.");
      if (account !== undefined) throw new UsageError("--account may only be given once.");
      account = parseAccount(value);
      i = next;
    } else if (arg === "--month" || arg.startsWith("--month=")) {
      const { value, next } = optionValue(args, i, "--month", "--month requires YYYY-MM.");
      if (month !== undefined) throw new UsageError("--month may only be given once.");
      month = parseMonth(value);
      i = next;
    } else if (arg.startsWith("--")) {
      throw new UsageError(`Unexpected argument "${arg}".`);
    } else {
      words.push(arg);
    }
  }
  return { text: parseQuery(words.join(" ")), account, month };
}

export function findCommand(args: string[], path: string): string {
  const query = parseFindArgs(args);
  const entries = matchingEntries(load(path).entries, query.text, {
    account: query.account,
    month: query.month,
  });
  if (entries.length === 0) return "No matching entries.";
  return formatFind(entries, query.account);
}

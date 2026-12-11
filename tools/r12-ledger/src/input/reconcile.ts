import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { parseDate } from "../validate/dates.ts";
import { parseStorePath } from "../validate/paths.ts";
import { parseAccount } from "../validate/text.ts";

export interface ReconcileQuery {
  account: string;
  csvPath: string;
  from?: string;
  to?: string;
}

export function parseReconcileArgs(args: string[]): ReconcileQuery {
  let from: string | undefined;
  let to: string | undefined;
  const positionals: string[] = [];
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
    } else {
      positionals.push(arg);
    }
  }
  if (positionals.length !== 2) throw new UsageError("reconcile requires <account> <statement.csv>.");
  if (from !== undefined && to !== undefined && from > to) {
    throw new UsageError("--from cannot be after --to.");
  }
  return {
    account: parseAccount(positionals[0]),
    csvPath: parseStorePath(positionals[1], "statement"),
    from,
    to,
  };
}

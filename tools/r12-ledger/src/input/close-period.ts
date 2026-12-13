import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { accountKind } from "../periods.ts";
import { parseMonth } from "../validate/dates.ts";
import { parseAccount } from "../validate/text.ts";

const DEFAULT_EQUITY = "Equity:Retained";

export function parseCloseArgs(args: string[]): { month: string; equity: string } {
  let month: string | undefined;
  let equity: string | undefined;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--equity" || arg.startsWith("--equity=")) {
      const { value, next } = optionValue(args, i, "--equity", "--equity requires an account.");
      if (equity !== undefined) throw new UsageError("--equity may only be given once.");
      equity = parseAccount(value);
      i = next;
    } else if (arg.startsWith("--")) {
      throw new UsageError(`Unexpected argument "${arg}".`);
    } else {
      positionals.push(arg);
    }
  }
  if (positionals.length > 1) throw new UsageError("close-period takes a single month (YYYY-MM).");
  if (positionals.length === 1) month = parseMonth(positionals[0]);
  if (month === undefined) throw new UsageError("close-period requires a month (YYYY-MM).");
  const account = equity ?? DEFAULT_EQUITY;
  if (accountKind(account) !== undefined) {
    throw new UsageError("The equity account cannot be an income or expense account.");
  }
  return { month, equity: account };
}

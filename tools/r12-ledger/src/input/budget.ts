import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import type { Budget } from "../types.ts";
import { parseAmount } from "../validate/amount.ts";
import { parseMonth } from "../validate/dates.ts";
import { parseAccount } from "../validate/text.ts";

export function parseBudgetMonth(args: string[]): string | undefined {
  let month: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--month" || arg.startsWith("--month=")) {
      const { value, next } = optionValue(args, i, "--month", "--month requires YYYY-MM.");
      if (month !== undefined) throw new UsageError("--month may only be given once.");
      month = parseMonth(value);
      i = next;
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  return month;
}

export function parseBudgetSet(args: string[]): Budget {
  if (args.length !== 3) {
    throw new UsageError("budget set requires <account> <YYYY-MM> <amount>.");
  }
  return {
    account: parseAccount(args[0]),
    month: parseMonth(args[1]),
    limit: parseAmount(args[2]),
  };
}

export function parseBudgetRemove(args: string[]): { account: string; month: string } {
  if (args.length !== 2) throw new UsageError("budget remove requires <account> <YYYY-MM>.");
  return { account: parseAccount(args[0]), month: parseMonth(args[1]) };
}

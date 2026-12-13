import { optionValue } from "../args.ts";
import { evaluateBudgets, formatAlerts, formatBudgetRows } from "../budget.ts";
import { parseMonth } from "../dates.ts";
import { UsageError } from "../errors.ts";
import { formatAmount, parseAmount } from "../money.ts";
import { load, save } from "../store.ts";
import { parseAccount } from "../text.ts";
import type { Budget } from "../types.ts";

function parseOptionalMonth(args: string[]): string | undefined {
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

function upsertBudget(budgets: Budget[], next: Budget): Budget[] {
  const index = budgets.findIndex((budget) => budget.account === next.account && budget.month === next.month);
  if (index === -1) return [...budgets, next];
  const copy = budgets.slice();
  copy[index] = next;
  return copy;
}

export function budgetCommand(args: string[], path: string): string {
  const [subcommand = "list", ...rest] = args;
  if (subcommand === "list" || subcommand === "alerts") {
    const month = parseOptionalMonth(rest);
    const data = load(path);
    const budgets = (data.budgets ?? []).filter((budget) => month === undefined || budget.month === month);
    const rows = evaluateBudgets(data.entries, budgets);
    return subcommand === "alerts" ? formatAlerts(rows) : formatBudgetRows(rows);
  }
  if (subcommand === "set") {
    if (rest.length !== 3) {
      throw new UsageError("budget set requires <account> <YYYY-MM> <amount>.");
    }
    const budget: Budget = {
      account: parseAccount(rest[0]),
      month: parseMonth(rest[1]),
      limit: parseAmount(rest[2]),
    };
    const data = load(path);
    data.budgets = upsertBudget(data.budgets ?? [], budget);
    save(path, data);
    return `Set ${budget.account} for ${budget.month} to ${formatAmount(budget.limit)}.`;
  }
  if (subcommand === "remove") {
    if (rest.length !== 2) throw new UsageError("budget remove requires <account> <YYYY-MM>.");
    const account = parseAccount(rest[0]);
    const month = parseMonth(rest[1]);
    const data = load(path);
    const budgets = data.budgets ?? [];
    if (!budgets.some((budget) => budget.account === account && budget.month === month)) {
      throw new Error(`No budget for ${account} in ${month}.`);
    }
    const remaining = budgets.filter((budget) => budget.account !== account || budget.month !== month);
    if (remaining.length === 0) delete data.budgets;
    else data.budgets = remaining;
    save(path, data);
    return `Removed budget for ${account} in ${month}.`;
  }
  throw new UsageError(`Unknown budget command "${subcommand}".`);
}

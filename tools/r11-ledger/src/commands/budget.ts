import { evaluateBudgets, formatAlerts, formatBudgetRows } from "../budget.ts";
import { parseBudgetMonth, parseBudgetRemove, parseBudgetSet } from "../input/budget.ts";
import { formatAmount } from "../money.ts";
import { load, save } from "../store.ts";
import { UsageError } from "../errors.ts";
import type { Budget } from "../types.ts";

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
    const month = parseBudgetMonth(rest);
    const data = load(path);
    const budgets = (data.budgets ?? []).filter((budget) => month === undefined || budget.month === month);
    const rows = evaluateBudgets(data.entries, budgets);
    return subcommand === "alerts" ? formatAlerts(rows) : formatBudgetRows(rows);
  }
  if (subcommand === "set") {
    const budget = parseBudgetSet(rest);
    const data = load(path);
    data.budgets = upsertBudget(data.budgets ?? [], budget);
    save(path, data);
    return `Set ${budget.account} for ${budget.month} to ${formatAmount(budget.limit)}.`;
  }
  if (subcommand === "remove") {
    const { account, month } = parseBudgetRemove(rest);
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

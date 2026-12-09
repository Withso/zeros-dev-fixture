import { renderTable } from "./format.ts";
import { addCents, formatAmount, subtractCents } from "./money.ts";
import type { Budget, Entry } from "./types.ts";

export type BudgetStatus = "under" | "near" | "at" | "over";

export interface BudgetRow {
  account: string;
  month: string;
  limit: number;
  spent: number;
  remaining: number;
  status: BudgetStatus;
}

// ceil(limit * 4 / 5) without overflowing a safe integer.
function nearFloor(limit: number): number {
  const quotient = Math.floor(limit / 5);
  const remainder = limit % 5;
  return quotient * 4 + [0, 1, 2, 3, 4][remainder];
}

export function budgetStatus(spent: number, limit: number): BudgetStatus {
  if (spent > limit) return "over";
  if (spent === limit) return "at";
  if (spent > 0 && spent >= nearFloor(limit)) return "near";
  return "under";
}

export function netDebits(entries: Entry[], account: string, month: string): number {
  let debit = 0;
  let credit = 0;
  for (const entry of entries) {
    if (entry.date.slice(0, 7) !== month) continue;
    for (const posting of entry.postings) {
      if (posting.account !== account) continue;
      debit = addCents(debit, posting.debit);
      credit = addCents(credit, posting.credit);
    }
  }
  const net = subtractCents(debit, credit);
  return net > 0 ? net : 0;
}

export function evaluateBudgets(entries: Entry[], budgets: Budget[]): BudgetRow[] {
  return budgets.map((budget) => {
    const spent = netDebits(entries, budget.account, budget.month);
    const status = budgetStatus(spent, budget.limit);
    const remaining = status === "over" ? 0 : subtractCents(budget.limit, spent);
    return {
      account: budget.account,
      month: budget.month,
      limit: budget.limit,
      spent,
      remaining,
      status,
    };
  });
}

function compareRows(left: BudgetRow, right: BudgetRow): number {
  if (left.month < right.month) return -1;
  if (left.month > right.month) return 1;
  if (left.account < right.account) return -1;
  if (left.account > right.account) return 1;
  return 0;
}

export function formatBudgetRows(rows: BudgetRow[]): string {
  if (rows.length === 0) return "No budgets.";
  const sorted = [...rows].sort(compareRows);
  return renderTable(
    ["Month", "Account", "Limit", "Spent", "Remaining", "Status"],
    sorted.map((row) => [
      row.month,
      row.account,
      formatAmount(row.limit),
      formatAmount(row.spent),
      formatAmount(row.remaining),
      row.status,
    ]),
    ["left", "left", "right", "right", "right", "left"],
  );
}

export function alertLine(row: BudgetRow): string {
  const state = row.status === "over" ? "over" : row.status === "at" ? "at" : "near";
  return `Alert: ${row.account} is ${state} budget for ${row.month} (spent ${formatAmount(row.spent)}, limit ${formatAmount(row.limit)}).`;
}

export function formatAlerts(rows: BudgetRow[]): string {
  const alerts = [...rows].filter((row) => row.status !== "under").sort(compareRows);
  if (alerts.length === 0) return "No budget alerts.";
  return alerts.map(alertLine).join("\n");
}

export function entryAlertText(entries: Entry[], budgets: Budget[] | undefined, entry: Entry): string {
  const month = entry.date.slice(0, 7);
  const touched = new Set(entry.postings.map((posting) => posting.account));
  const relevant = (budgets ?? []).filter((budget) => budget.month === month && touched.has(budget.account));
  const alerts = evaluateBudgets(entries, relevant).filter((row) => row.status !== "under");
  if (alerts.length === 0) return "";
  return formatAlerts(alerts);
}

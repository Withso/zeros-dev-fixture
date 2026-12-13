import type { LedgerData } from "./types.ts";

function inRange(date: string, since?: string, until?: string): boolean {
  if (since !== undefined && date < since) return false;
  if (until !== undefined && date > until) return false;
  return true;
}

function monthOverlaps(month: string, since?: string, until?: string): boolean {
  if (since !== undefined && month < since.slice(0, 7)) return false;
  if (until !== undefined && month > until.slice(0, 7)) return false;
  return true;
}

export function selectLedger(data: LedgerData, since?: string, until?: string): LedgerData {
  if (since === undefined && until === undefined) return data;
  const selected: LedgerData = {
    nextId: data.nextId,
    entries: data.entries.filter((entry) => inRange(entry.date, since, until)),
  };
  if (data.budgets !== undefined) {
    const budgets = data.budgets.filter((budget) => monthOverlaps(budget.month, since, until));
    if (budgets.length > 0) selected.budgets = budgets;
  }
  if (data.closedPeriods !== undefined) {
    const closedPeriods = data.closedPeriods.filter((month) => monthOverlaps(month, since, until));
    if (closedPeriods.length > 0) selected.closedPeriods = closedPeriods;
  }
  return selected;
}

export function formatLedgerJson(data: LedgerData): string {
  return JSON.stringify(data, null, 2);
}

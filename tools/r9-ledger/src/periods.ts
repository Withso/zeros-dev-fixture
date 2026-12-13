import type { RateTable } from "./currency.ts";
import { monthEnd, nextMonthStart } from "./dates.ts";
import { renderTable } from "./format.ts";
import { trialBalance } from "./ledger.ts";
import { formatAmount } from "./money.ts";
import type { CarriedBalance, ClosedPeriod, Entry } from "./types.ts";

export function blockingMonth(closed: ClosedPeriod[] | undefined, date: string): string | undefined {
  if (closed === undefined || closed.length === 0) return undefined;
  const month = date.slice(0, 7);
  let blocker: string | undefined;
  for (const period of closed) {
    if (period.month < month) continue;
    if (blocker === undefined || period.month < blocker) blocker = period.month;
  }
  return blocker;
}

export function assertPeriodOpen(closed: ClosedPeriod[] | undefined, date: string): void {
  const blocker = blockingMonth(closed, date);
  if (blocker === undefined) return;
  const month = date.slice(0, 7);
  if (blocker === month) throw new Error(`Period ${month} is closed.`);
  throw new Error(`Period ${blocker} is already closed.`);
}

export function earliestUnclosedMonth(entries: Entry[], closed: ClosedPeriod[], target: string): string | undefined {
  const locked = new Set(closed.map((period) => period.month));
  let earliest: string | undefined;
  for (const entry of entries) {
    const month = entry.date.slice(0, 7);
    if (month >= target || locked.has(month)) continue;
    if (earliest === undefined || month < earliest) earliest = month;
  }
  return earliest;
}

export function carryBalances(entries: Entry[], month: string, rates?: RateTable): CarriedBalance[] {
  return trialBalance(entries, monthEnd(month), undefined, rates).rows.map((row) => ({
    account: row.account,
    debit: row.debit,
    credit: row.credit,
  }));
}

export function formatClose(month: string, balances: CarriedBalance[], base?: string): string {
  const closed = base === undefined ? `Closed ${month}.` : `Closed ${month} in ${base}.`;
  if (balances.length === 0) return `${closed} No balances to carry forward.`;
  const noun = balances.length === 1 ? "account" : "accounts";
  const table = renderTable(
    ["Account", "Debit", "Credit"],
    balances.map((row) => [
      row.account,
      row.debit === 0 ? "" : formatAmount(row.debit),
      row.credit === 0 ? "" : formatAmount(row.credit),
    ]),
    ["left", "right", "right"],
  );
  return `${closed} Carried ${balances.length} ${noun} forward to ${nextMonthStart(month)}.\n${table}`;
}

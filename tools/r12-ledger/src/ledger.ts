import { addCents, subtractCents } from "./money.ts";
import type { Entry, Posting } from "./types.ts";

export interface TrialRow {
  account: string;
  debit: number;
  credit: number;
}

export interface TrialBalance {
  considered: number;
  rows: TrialRow[];
  totalDebit: number;
  totalCredit: number;
}

export function compareEntries(left: Entry, right: Entry): number {
  if (left.date < right.date) return -1;
  if (left.date > right.date) return 1;
  return left.id - right.id;
}

export function entryTotal(postings: Posting[]): number {
  return postings.reduce((sum, posting) => addCents(sum, posting.debit), 0);
}

export function reversedPostings(postings: Posting[]): Posting[] {
  return postings.map((posting) => ({
    account: posting.account,
    debit: posting.credit,
    credit: posting.debit,
  }));
}

export function trialBalance(entries: Entry[], asOf?: string): TrialBalance {
  const nets = new Map<string, number>();
  let considered = 0;
  let movementDebit = 0;
  let movementCredit = 0;
  for (const entry of entries) {
    if (asOf !== undefined && entry.date > asOf) continue;
    considered += 1;
    for (const posting of entry.postings) {
      movementDebit = addCents(movementDebit, posting.debit);
      movementCredit = addCents(movementCredit, posting.credit);
      const current = nets.get(posting.account) ?? 0;
      nets.set(posting.account, addCents(current, subtractCents(posting.debit, posting.credit)));
    }
  }
  if (movementDebit !== movementCredit) throw new Error("Trial balance does not balance.");
  const rows: TrialRow[] = [];
  for (const [account, net] of nets) {
    if (net === 0) continue;
    if (net > 0) rows.push({ account, debit: net, credit: 0 });
    else rows.push({ account, debit: 0, credit: -net });
  }
  rows.sort((left, right) => (left.account < right.account ? -1 : left.account > right.account ? 1 : 0));
  let totalDebit = 0;
  let totalCredit = 0;
  for (const row of rows) {
    totalDebit = addCents(totalDebit, row.debit);
    totalCredit = addCents(totalCredit, row.credit);
  }
  if (totalDebit !== totalCredit) throw new Error("Trial balance does not balance.");
  return { considered, rows, totalDebit, totalCredit };
}

export interface AccountTotal {
  account: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface DetailedTrial {
  considered: number;
  rows: AccountTotal[];
  totalDebit: number;
  totalCredit: number;
}

// Gross debit and credit totals for every account with activity on or before asOf.
export function detailedTrialBalance(entries: Entry[], asOf: string): DetailedTrial {
  const totals = new Map<string, { debit: number; credit: number }>();
  let considered = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  for (const entry of entries) {
    if (entry.date > asOf) continue;
    considered += 1;
    for (const posting of entry.postings) {
      totalDebit = addCents(totalDebit, posting.debit);
      totalCredit = addCents(totalCredit, posting.credit);
      const current = totals.get(posting.account) ?? { debit: 0, credit: 0 };
      totals.set(posting.account, {
        debit: addCents(current.debit, posting.debit),
        credit: addCents(current.credit, posting.credit),
      });
    }
  }
  if (totalDebit !== totalCredit) throw new Error("Trial balance does not balance.");
  const detailRows = [...totals.entries()]
    .map(([account, sums]) => ({
      account,
      debit: sums.debit,
      credit: sums.credit,
      balance: subtractCents(sums.debit, sums.credit),
    }))
    .sort((left, right) => (left.account < right.account ? -1 : left.account > right.account ? 1 : 0));
  return { considered, rows: detailRows, totalDebit, totalCredit };
}

export function entriesInMonth(entries: Entry[], month: string): Entry[] {
  return entries.filter((entry) => entry.date.slice(0, 7) === month).sort(compareEntries);
}

export interface EntryFilter {
  account?: string;
  month?: string;
}

export function matchingEntries(entries: Entry[], query: string, filter: EntryFilter = {}): Entry[] {
  return entries.filter((entry) => {
    if (filter.month !== undefined && entry.date.slice(0, 7) !== filter.month) return false;
    if (!entry.description.includes(query)) return false;
    if (filter.account !== undefined && !entry.postings.some((posting) => posting.account === filter.account)) {
      return false;
    }
    return true;
  }).sort(compareEntries);
}

export function accountActivity(entries: Entry[]): TrialRow[] {
  const totals = new Map<string, TrialRow>();
  for (const entry of entries) {
    for (const posting of entry.postings) {
      const current = totals.get(posting.account) ?? { account: posting.account, debit: 0, credit: 0 };
      totals.set(posting.account, {
        account: posting.account,
        debit: addCents(current.debit, posting.debit),
        credit: addCents(current.credit, posting.credit),
      });
    }
  }
  return [...totals.values()].sort((left, right) =>
    left.account < right.account ? -1 : left.account > right.account ? 1 : 0,
  );
}

export interface StatementLine {
  date: string;
  id: number;
  description: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface StatementRange {
  from?: string;
  to?: string;
}

// Running balance is debit-positive, matching the trial balance net.
export function accountStatement(entries: Entry[], account: string, range: StatementRange = {}): StatementLine[] {
  const lines: StatementLine[] = [];
  let balance = 0;
  for (const entry of entries.slice().sort(compareEntries)) {
    if (range.from !== undefined && entry.date < range.from) continue;
    if (range.to !== undefined && entry.date > range.to) continue;
    for (const posting of entry.postings) {
      if (posting.account !== account) continue;
      balance = addCents(balance, subtractCents(posting.debit, posting.credit));
      lines.push({
        date: entry.date,
        id: entry.id,
        description: entry.description,
        debit: posting.debit,
        credit: posting.credit,
        balance,
      });
    }
  }
  return lines;
}

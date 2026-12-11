import { renderTable } from "./format.ts";
import { compareEntries } from "./ledger.ts";
import { addCents, formatAmount } from "./money.ts";
import { tagPhrase } from "./tags.ts";
import type { Entry } from "./types.ts";

export interface LargestEntry {
  id: number;
  date: string;
  description: string;
  amount: number;
  side: "debit" | "credit";
}

export interface AccountStats {
  account: string;
  count: number;
  totalDebit: number;
  totalCredit: number;
  average: number;
  largest: LargestEntry;
}

export function roundHalfUp(sum: number, count: number): number {
  if (!Number.isSafeInteger(sum) || !Number.isSafeInteger(count) || count < 1) {
    throw new Error("Amount overflow.");
  }
  const half = Math.floor(count / 2);
  const shifted = sum + half;
  if (!Number.isSafeInteger(shifted)) throw new Error("Amount overflow.");
  return Math.floor(shifted / count);
}

export function accountStats(entries: Entry[], from?: string, to?: string): AccountStats[] {
  const totals = new Map<string, AccountStats & { amountSum: number }>();
  const selected = entries
    .filter((entry) => (from === undefined || entry.date >= from) && (to === undefined || entry.date <= to))
    .sort(compareEntries);
  for (const entry of selected) {
    for (const posting of entry.postings) {
      const amount = posting.debit > 0 ? posting.debit : posting.credit;
      const side: LargestEntry["side"] = posting.debit > 0 ? "debit" : "credit";
      const largest: LargestEntry = {
        id: entry.id,
        date: entry.date,
        description: entry.description,
        amount,
        side,
      };
      const current = totals.get(posting.account);
      if (current === undefined) {
        totals.set(posting.account, {
          account: posting.account,
          count: 1,
          totalDebit: posting.debit,
          totalCredit: posting.credit,
          average: 0,
          amountSum: amount,
          largest,
        });
        continue;
      }
      current.count += 1;
      current.totalDebit = addCents(current.totalDebit, posting.debit);
      current.totalCredit = addCents(current.totalCredit, posting.credit);
      current.amountSum = addCents(current.amountSum, amount);
      if (amount > current.largest.amount) current.largest = largest;
    }
  }
  return [...totals.values()]
    .map((row) => ({
      account: row.account,
      count: row.count,
      totalDebit: row.totalDebit,
      totalCredit: row.totalCredit,
      average: roundHalfUp(row.amountSum, row.count),
      largest: row.largest,
    }))
    .sort((left, right) => (left.account < right.account ? -1 : left.account > right.account ? 1 : 0));
}

function emptyMessage(from?: string, to?: string, tags: string[] = []): string {
  const tagged = tagPhrase(tags);
  if (from !== undefined && to !== undefined) return `No entries${tagged} from ${from} to ${to}.`;
  if (from !== undefined) return `No entries${tagged} on or after ${from}.`;
  if (to !== undefined) return `No entries${tagged} on or before ${to}.`;
  return `No entries${tagged}.`;
}

function largestText(largest: LargestEntry): string {
  const side = largest.side === "debit" ? "DR" : "CR";
  return `#${largest.id} ${largest.description} (${largest.date}, ${formatAmount(largest.amount)} ${side})`;
}

export function formatStats(rows: AccountStats[], from?: string, to?: string, tags: string[] = []): string {
  if (rows.length === 0) return emptyMessage(from, to, tags);
  return renderTable(
    ["Account", "Count", "Debit", "Credit", "Average", "Largest"],
    rows.map((row) => [
      row.account,
      String(row.count),
      formatAmount(row.totalDebit),
      formatAmount(row.totalCredit),
      formatAmount(row.average),
      largestText(row.largest),
    ]),
    ["left", "right", "right", "right", "right", "left"],
  );
}

export function formatStatsJson(rows: AccountStats[], from?: string, to?: string, tags: string[] = []): string {
  const accounts = rows.map((row) => ({
    account: row.account,
    count: row.count,
    totalDebit: formatAmount(row.totalDebit),
    totalCredit: formatAmount(row.totalCredit),
    average: formatAmount(row.average),
    largest: {
      id: row.largest.id,
      date: row.largest.date,
      description: row.largest.description,
      amount: formatAmount(row.largest.amount),
      side: row.largest.side,
    },
  }));
  return JSON.stringify(
    {
      ...(tags.length > 0 ? { tags } : {}),
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      accounts,
    },
    null,
    2,
  );
}

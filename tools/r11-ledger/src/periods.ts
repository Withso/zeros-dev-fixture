import { MAX_POSTINGS } from "./validate/limits.ts";
import { addCents, subtractCents } from "./money.ts";
import { recurringDate } from "./recurring.ts";
import type { Entry, Posting } from "./types.ts";

export function assertPeriodOpen(closedPeriods: string[] | undefined, date: string): void {
  const month = date.slice(0, 7);
  if (closedPeriods?.includes(month)) throw new Error(`Period ${month} is closed.`);
}

export function accountKind(account: string): "income" | "expense" | undefined {
  if (account === "Income" || account.startsWith("Income:")) return "income";
  if (account === "Expenses" || account.startsWith("Expenses:")) return "expense";
  return undefined;
}

export interface ClosePlan {
  date: string;
  description: string;
  postings: Posting[];
  netIncome: number;
}

// Month activity only: income and expense postings dated in that month.
export function planClose(entries: Entry[], month: string, equity: string): ClosePlan | undefined {
  const nets = new Map<string, number>();
  for (const entry of entries) {
    if (entry.date.slice(0, 7) !== month) continue;
    for (const posting of entry.postings) {
      if (accountKind(posting.account) === undefined) continue;
      const current = nets.get(posting.account) ?? 0;
      nets.set(posting.account, addCents(current, subtractCents(posting.debit, posting.credit)));
    }
  }
  const accounts = [...nets.entries()]
    .filter(([, balance]) => balance !== 0)
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
  if (accounts.length === 0) return undefined;

  const postings: Posting[] = [];
  let debit = 0;
  let credit = 0;
  for (const [account, balance] of accounts) {
    if (balance > 0) {
      postings.push({ account, debit: 0, credit: balance });
      credit = addCents(credit, balance);
    } else {
      const amount = -balance;
      postings.push({ account, debit: amount, credit: 0 });
      debit = addCents(debit, amount);
    }
  }
  const netIncome = subtractCents(debit, credit);
  if (netIncome > 0) postings.push({ account: equity, debit: 0, credit: netIncome });
  else if (netIncome < 0) postings.push({ account: equity, debit: -netIncome, credit: 0 });
  if (postings.length > MAX_POSTINGS) {
    throw new Error(`The closing entry would have ${postings.length} postings, and an entry can have at most ${MAX_POSTINGS}.`);
  }
  return {
    date: recurringDate(month, 31),
    description: `Close ${month}`,
    postings,
    netIncome,
  };
}

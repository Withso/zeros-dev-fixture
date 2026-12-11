/** Integer cents. Exactly one of debit or credit is positive. */
export interface Posting {
  account: string;
  debit: number;
  credit: number;
}

export interface Entry {
  id: number;
  date: string;
  description: string;
  currency?: string;
  tags?: string[];
  postings: Posting[];
  recurringId?: number;
}

export interface Recurring {
  id: number;
  frequency: "monthly" | "weekly";
  start: string;
  description: string;
  currency?: string;
  postings: Posting[];
}

export interface Budget {
  account: string;
  month: string;
  limit: number;
}

export interface CarriedBalance {
  account: string;
  debit: number;
  credit: number;
}

export interface ClosedPeriod {
  month: string;
  balances: CarriedBalance[];
}

export interface LedgerData {
  nextId: number;
  entries: Entry[];
  budgets?: Budget[];
  recurring?: Recurring[];
  nextRecurringId?: number;
  closedPeriods?: ClosedPeriod[];
}

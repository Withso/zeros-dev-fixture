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
  postings: Posting[];
  recurringId?: number;
}

export interface Recurring {
  id: number;
  day: number;
  description: string;
  postings: Posting[];
}

export interface Budget {
  account: string;
  month: string;
  limit: number;
}

export interface LedgerData {
  nextId: number;
  entries: Entry[];
  recurring?: Recurring[];
  nextRecurringId?: number;
  budgets?: Budget[];
  closedPeriods?: string[];
}

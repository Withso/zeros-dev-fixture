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
}

export interface LedgerData {
  nextId: number;
  entries: Entry[];
}

import { UsageError } from "../errors.ts";
import { addCents, formatAmount } from "../money.ts";
import type { Posting } from "../types.ts";
import { parseAmount } from "./amount.ts";
import { assertPostingCount } from "./limits.ts";
import { parseAccount } from "./text.ts";

export interface PostingInput {
  side: "debit" | "credit";
  account: string;
  amount: string;
}

export function buildPostings(parts: PostingInput[]): Posting[] {
  assertPostingCount(parts.length);
  const postings: Posting[] = parts.map((part) => {
    const cents = parseAmount(part.amount);
    const account = parseAccount(part.account);
    return part.side === "debit"
      ? { account, debit: cents, credit: 0 }
      : { account, debit: 0, credit: cents };
  });
  let debit = 0;
  let credit = 0;
  try {
    for (const posting of postings) {
      debit = addCents(debit, posting.debit);
      credit = addCents(credit, posting.credit);
    }
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  if (debit !== credit) {
    throw new UsageError(`Debits (${formatAmount(debit)}) must equal credits (${formatAmount(credit)}).`);
  }
  return postings;
}

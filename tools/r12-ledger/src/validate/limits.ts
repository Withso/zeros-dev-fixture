import { UsageError } from "../errors.ts";

export const MAX_POSTINGS = 20;

export function assertPostingCount(count: number): void {
  if (count < 2) throw new UsageError("An entry needs at least two postings.");
  if (count > MAX_POSTINGS) throw new UsageError(`An entry can have at most ${MAX_POSTINGS} postings.`);
}

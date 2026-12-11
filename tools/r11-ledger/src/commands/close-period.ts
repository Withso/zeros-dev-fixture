import { parseCloseArgs } from "../input/close-period.ts";
import { formatAmount } from "../money.ts";
import { planClose } from "../periods.ts";
import { load, save } from "../store.ts";
import type { Entry } from "../types.ts";

export function closePeriodCommand(args: string[], path: string): string {
  const { month, equity } = parseCloseArgs(args);
  const data = load(path);
  const closed = data.closedPeriods ?? [];
  if (closed.includes(month)) throw new Error(`Period ${month} is already closed.`);
  const later = closed.find((period) => period > month);
  if (later !== undefined) throw new Error(`Period ${later} is already closed.`);
  const plan = planClose(data.entries, month, equity);
  let entryId: number | undefined;
  if (plan !== undefined) {
    const nextId = data.nextId + 1;
    if (!Number.isSafeInteger(data.nextId) || data.nextId < 1 || !Number.isSafeInteger(nextId)) {
      throw new Error("The next entry id is too large.");
    }
    const entry: Entry = {
      id: data.nextId,
      date: plan.date,
      description: plan.description,
      postings: plan.postings,
    };
    data.entries.push(entry);
    data.nextId = nextId;
    entryId = entry.id;
  }
  data.closedPeriods = [...closed, month].sort();
  save(path, data);
  if (plan === undefined || entryId === undefined) {
    return `Closed ${month}. No income or expense balances to move.`;
  }
  const amount = formatAmount(Math.abs(plan.netIncome));
  if (plan.netIncome > 0) return `Closed ${month} (#${entryId}): net income ${amount} to ${equity}.`;
  if (plan.netIncome < 0) return `Closed ${month} (#${entryId}): net loss ${amount} to ${equity}.`;
  return `Closed ${month} (#${entryId}): net income 0.00.`;
}

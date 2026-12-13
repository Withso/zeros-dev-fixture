import { entryAlertText } from "../budget.ts";
import { parseAddArgs } from "../input/add.ts";
import { assertPeriodOpen } from "../periods.ts";
import { entryTotal } from "../ledger.ts";
import { formatAmount } from "../money.ts";
import { load, save } from "../store.ts";
import type { Entry } from "../types.ts";

export function addCommand(args: string[], path: string): string {
  const input = parseAddArgs(args);
  const data = load(path);
  assertPeriodOpen(data.closedPeriods, input.date);
  const nextId = data.nextId + 1;
  if (!Number.isSafeInteger(data.nextId) || data.nextId < 1 || !Number.isSafeInteger(nextId)) {
    throw new Error("The next entry id is too large.");
  }
  const entry: Entry = {
    id: data.nextId,
    date: input.date,
    description: input.description,
    postings: input.postings,
  };
  data.entries.push(entry);
  data.nextId = nextId;
  save(path, data);
  const summary = `Added #${entry.id}: ${entry.description} (${entry.date}, ${formatAmount(entryTotal(entry.postings))})`;
  const alerts = entryAlertText(data.entries, data.budgets, entry);
  return alerts === "" ? summary : `${summary}\n${alerts}`;
}

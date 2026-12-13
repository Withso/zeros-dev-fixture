import { entryAlertText } from "../budget.ts";
import { parseAddArgs } from "../input/add.ts";
import { assertPeriodOpen } from "../periods.ts";
import { entryTotal } from "../ledger.ts";
import { formatAmount } from "../money.ts";
import { load, save } from "../store.ts";
import { takeTags } from "../tags.ts";
import type { Entry } from "../types.ts";

export function addCommand(args: string[], path: string): string {
  const tagged = takeTags(args);
  const input = parseAddArgs(tagged.rest);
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
  if (tagged.tags.length > 0) entry.tags = tagged.tags;
  data.entries.push(entry);
  data.nextId = nextId;
  const labels = entry.tags === undefined ? "" : ` [${entry.tags.join(", ")}]`;
  const summary = `Added #${entry.id}: ${entry.description} (${entry.date}, ${formatAmount(entryTotal(entry.postings))})${labels}`;
  const alerts = entryAlertText(data.entries, data.budgets, entry);
  save(path, data);
  return alerts === "" ? summary : `${summary}\n${alerts}`;
}

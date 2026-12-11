import { parseReverseArgs } from "../input/reverse.ts";
import { assertPeriodOpen } from "../periods.ts";
import { entryTotal, reversedPostings } from "../ledger.ts";
import { formatAmount } from "../money.ts";
import { load, save } from "../store.ts";
import type { Entry } from "../types.ts";
import { parseDate, parseDescription } from "../validate/index.ts";

export function reverseCommand(args: string[], path: string): string {
  const input = parseReverseArgs(args);
  const chosenDate = input.date === undefined ? undefined : parseDate(input.date);
  const chosenDescription = input.description === undefined ? undefined : parseDescription(input.description);
  const data = load(path);
  const source = data.entries.find((entry) => entry.id === input.id);
  if (source === undefined) throw new Error(`No entry #${input.id}.`);
  const description = chosenDescription ?? parseDescription(`Reverse #${source.id}: ${source.description}`);
  const date = chosenDate ?? source.date;
  assertPeriodOpen(data.closedPeriods, date);
  const nextId = data.nextId + 1;
  if (!Number.isSafeInteger(data.nextId) || data.nextId < 1 || !Number.isSafeInteger(nextId)) {
    throw new Error("The next entry id is too large.");
  }
  const entry: Entry = {
    id: data.nextId,
    date,
    description,
    postings: reversedPostings(source.postings),
  };
  const summary = `Reversed #${source.id} as #${entry.id}: ${entry.description} (${entry.date}, ${formatAmount(entryTotal(entry.postings))})`;
  data.entries.push(entry);
  data.nextId = nextId;
  save(path, data);
  return summary;
}

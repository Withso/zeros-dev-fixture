import { splitFlag } from "../args.ts";
import { parseDate } from "../dates.ts";
import { UsageError } from "../errors.ts";
import { entryTotal } from "../ledger.ts";
import { formatAmount } from "../money.ts";
import { assertPeriodOpen } from "../periods.ts";
import { load, save } from "../store.ts";
import { parseDescription } from "../text.ts";
import type { Entry, Posting } from "../types.ts";

export interface ReverseInput {
  id: number;
  date?: string;
  description?: string;
}

export function parseEntryId(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw)) throw new UsageError(`Invalid id "${raw}". Use a positive integer.`);
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || String(id) !== raw) {
    throw new UsageError(`Invalid id "${raw}". Use a positive integer.`);
  }
  return id;
}

export function parseReverseArgs(args: string[]): ReverseInput {
  let id: number | undefined;
  let date: string | undefined;
  let description: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      if (id !== undefined) throw new UsageError("reverse takes a single id.");
      id = parseEntryId(arg);
      continue;
    }
    const { flag, inline } = splitFlag(arg);
    if (flag === "--date") {
      const value = inline !== undefined ? inline : args[++i];
      if (value === undefined || value === "" || (inline === undefined && value.startsWith("--"))) {
        throw new UsageError("--date requires YYYY-MM-DD.");
      }
      if (date !== undefined) throw new UsageError("--date may only be given once.");
      date = value;
    } else if (flag === "--desc" || flag === "--description") {
      if (description !== undefined) throw new UsageError("description may only be given once.");
      if (inline !== undefined) {
        if (inline === "") throw new UsageError("--desc requires text.");
        description = inline;
      } else {
        const words: string[] = [];
        while (i + 1 < args.length && !args[i + 1].startsWith("--")) words.push(args[++i]);
        if (words.length === 0) throw new UsageError("--desc requires text.");
        description = words.join(" ");
      }
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  if (id === undefined) throw new UsageError("reverse requires an entry id.");
  return { id, date, description };
}

function swappedPostings(postings: Posting[]): Posting[] {
  return postings.map((posting) => ({
    account: posting.account,
    debit: posting.credit,
    credit: posting.debit,
  }));
}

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
    postings: swappedPostings(source.postings),
  };
  data.entries.push(entry);
  data.nextId = nextId;
  save(path, data);
  return `Reversed #${source.id} as #${entry.id}: ${entry.description} (${entry.date}, ${formatAmount(entryTotal(entry.postings))})`;
}

import { addCents, formatAmount } from "./money.ts";
import type { Budget, Entry, LedgerData, Posting, Recurring } from "./types.ts";
import { isRealDate, isRealMonth } from "./validate/dates.ts";
import { MAX_POSTINGS } from "./validate/limits.ts";
import { MAX_TAGS, tagIssue } from "./tags.ts";
import { accountIssue, descriptionIssue } from "./validate/text.ts";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function fail(path: string, detail: string): never {
  throw new Error(`Invalid ledger file ${path}: ${detail}`);
}

function readPosting(path: string, value: unknown, where: string): Posting {
  if (!isObject(value)) fail(path, `${where} is not an object`);
  const issue = accountIssue(value.account, `${where}.account`);
  if (issue) fail(path, issue);
  if (!isSafeInt(value.debit) || value.debit < 0) {
    fail(path, `${where}.debit must be a nonnegative integer`);
  }
  if (!isSafeInt(value.credit) || value.credit < 0) {
    fail(path, `${where}.credit must be a nonnegative integer`);
  }
  if ((value.debit === 0) === (value.credit === 0)) {
    fail(path, `${where} must be either a debit or a credit`);
  }
  return { account: value.account as string, debit: value.debit, credit: value.credit };
}

function readEntry(path: string, value: unknown, index: number, seen: Set<number>): Entry {
  const where = `entries[${index}]`;
  if (!isObject(value)) fail(path, `${where} is not an object`);
  if (!isSafeInt(value.id) || value.id < 1) fail(path, `${where}.id must be a positive integer`);
  if (seen.has(value.id)) fail(path, `duplicate entry id ${value.id}`);
  seen.add(value.id);
  if (typeof value.date !== "string" || !isRealDate(value.date)) {
    fail(path, `${where}.date is not a real calendar date`);
  }
  const described = descriptionIssue(value.description, `${where}.description`);
  if (described) fail(path, described);
  if (!Array.isArray(value.postings) || value.postings.length < 2) {
    fail(path, `${where}.postings must contain at least two postings`);
  }
  if (value.postings.length > MAX_POSTINGS) {
    fail(path, `${where}.postings can have at most ${MAX_POSTINGS} postings`);
  }
  const postings = value.postings.map((posting, postingIndex) =>
    readPosting(path, posting, `${where}.postings[${postingIndex}]`),
  );
  let debit = 0;
  let credit = 0;
  try {
    for (const posting of postings) {
      debit = addCents(debit, posting.debit);
      credit = addCents(credit, posting.credit);
    }
  } catch (error) {
    fail(path, `${where}: ${(error as Error).message}`);
  }
  if (debit !== credit) {
    fail(path, `${where} debits (${formatAmount(debit)}) must equal credits (${formatAmount(credit)})`);
  }
  const entry: Entry = {
    id: value.id,
    date: value.date as string,
    description: value.description as string,
    postings,
  };
  if (value.tags !== undefined) {
    const tags = readTags(path, value.tags, `${where}.tags`);
    if (tags.length > 0) entry.tags = tags;
  }
  if (value.recurringId !== undefined) {
    if (!isSafeInt(value.recurringId) || value.recurringId < 1) {
      fail(path, `${where}.recurringId must be a positive integer`);
    }
    entry.recurringId = value.recurringId;
  }
  return entry;
}

function readTags(path: string, value: unknown, where: string): string[] {
  if (!Array.isArray(value)) fail(path, `${where} must be an array`);
  if (value.length > MAX_TAGS) fail(path, `${where} can have at most ${MAX_TAGS} tags`);
  const tags: string[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < value.length; index++) {
    const issue = tagIssue(value[index]);
    if (issue) fail(path, `${where}[${index}] ${issue}`);
    const tag = value[index] as string;
    if (seen.has(tag)) fail(path, `duplicate tag ${tag}`);
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

function readRecurring(path: string, value: unknown, index: number, seen: Set<number>): Recurring {
  const where = `recurring[${index}]`;
  if (!isObject(value)) fail(path, `${where} is not an object`);
  if (!isSafeInt(value.id) || value.id < 1) fail(path, `${where}.id must be a positive integer`);
  if (seen.has(value.id)) fail(path, `duplicate recurring id ${value.id}`);
  seen.add(value.id);
  if (!isSafeInt(value.day) || value.day < 1 || value.day > 31) {
    fail(path, `${where}.day must be an integer from 1 to 31`);
  }
  const described = descriptionIssue(value.description, `${where}.description`);
  if (described) fail(path, described);
  if (!Array.isArray(value.postings) || value.postings.length < 2) {
    fail(path, `${where}.postings must contain at least two postings`);
  }
  if (value.postings.length > MAX_POSTINGS) {
    fail(path, `${where}.postings can have at most ${MAX_POSTINGS} postings`);
  }
  const postings = value.postings.map((posting, postingIndex) =>
    readPosting(path, posting, `${where}.postings[${postingIndex}]`),
  );
  let debit = 0;
  let credit = 0;
  try {
    for (const posting of postings) {
      debit = addCents(debit, posting.debit);
      credit = addCents(credit, posting.credit);
    }
  } catch (error) {
    fail(path, `${where}: ${(error as Error).message}`);
  }
  if (debit !== credit) {
    fail(path, `${where} debits (${formatAmount(debit)}) must equal credits (${formatAmount(credit)})`);
  }
  return {
    id: value.id,
    day: value.day,
    description: value.description as string,
    postings,
  };
}

function readBudget(path: string, value: unknown, index: number, seen: Set<string>): Budget {
  const where = `budgets[${index}]`;
  if (!isObject(value)) fail(path, `${where} is not an object`);
  const issue = accountIssue(value.account, `${where}.account`);
  if (issue) fail(path, issue);
  if (typeof value.month !== "string" || !isRealMonth(value.month)) {
    fail(path, `${where}.month must be YYYY-MM`);
  }
  if (!isSafeInt(value.limit) || value.limit < 1) {
    fail(path, `${where}.limit must be a positive integer`);
  }
  const key = `${value.month}\0${value.account as string}`;
  if (seen.has(key)) fail(path, `duplicate budget for ${value.account as string} in ${value.month}`);
  seen.add(key);
  return { account: value.account as string, month: value.month, limit: value.limit };
}

export function parseLedger(path: string, parsed: unknown): LedgerData {
  if (!isObject(parsed) || !Array.isArray(parsed.entries)) {
    throw new Error(`Invalid ledger file ${path}: missing "entries" array`);
  }
  const seen = new Set<number>();
  const entries = parsed.entries.map((entry, index) => readEntry(path, entry, index, seen));
  const maxId = entries.reduce((max, entry) => Math.max(max, entry.id), 0);
  let nextId: number;
  if (parsed.nextId === undefined) nextId = maxId + 1;
  else if (!isSafeInt(parsed.nextId) || parsed.nextId < 1) {
    throw new Error(`Invalid ledger file ${path}: nextId must be a positive integer`);
  } else nextId = Math.max(parsed.nextId, maxId + 1);
  if (!Number.isSafeInteger(nextId)) {
    throw new Error(`Invalid ledger file ${path}: nextId overflow`);
  }
  const data: LedgerData = { nextId, entries };
  let recurring: Recurring[] = [];
  if (parsed.recurring !== undefined) {
    if (!Array.isArray(parsed.recurring)) fail(path, `"recurring" must be an array`);
    const seenRecurring = new Set<number>();
    recurring = parsed.recurring.map((item, index) => readRecurring(path, item, index, seenRecurring));
    if (recurring.length > 0) data.recurring = recurring;
  }
  const maxRecurringId = recurring.reduce((max, item) => Math.max(max, item.id), 0);
  if (parsed.nextRecurringId === undefined) {
    if (maxRecurringId > 0) data.nextRecurringId = maxRecurringId + 1;
  } else if (!isSafeInt(parsed.nextRecurringId) || parsed.nextRecurringId < 1) {
    fail(path, "nextRecurringId must be a positive integer");
  } else {
    const nextRecurringId = Math.max(parsed.nextRecurringId, maxRecurringId + 1);
    if (!Number.isSafeInteger(nextRecurringId)) fail(path, "nextRecurringId overflow");
    data.nextRecurringId = nextRecurringId;
  }
  if (parsed.budgets !== undefined) {
    if (!Array.isArray(parsed.budgets)) fail(path, `"budgets" must be an array`);
    const seenBudgets = new Set<string>();
    const budgets = parsed.budgets.map((budget, index) => readBudget(path, budget, index, seenBudgets));
    if (budgets.length > 0) data.budgets = budgets;
  }
  if (parsed.closedPeriods !== undefined) {
    if (!Array.isArray(parsed.closedPeriods)) fail(path, `"closedPeriods" must be an array`);
    const seenPeriods = new Set<string>();
    const closedPeriods: string[] = [];
    for (let index = 0; index < parsed.closedPeriods.length; index++) {
      const value = parsed.closedPeriods[index];
      if (typeof value !== "string" || !isRealMonth(value)) {
        fail(path, `closedPeriods[${index}] must be YYYY-MM`);
      }
      if (seenPeriods.has(value)) fail(path, `duplicate closed period ${value}`);
      seenPeriods.add(value);
      closedPeriods.push(value);
    }
    if (closedPeriods.length > 0) data.closedPeriods = closedPeriods;
  }
  return data;
}

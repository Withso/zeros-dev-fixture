import { existsSync, readFileSync, statSync } from "node:fs";
import { parseImportedEntries } from "../csv/import.ts";
import { parseImportPath } from "../input/import.ts";
import { assertPeriodOpen } from "../periods.ts";
import { parseLedger } from "../schema.ts";
import { load, save, type LedgerData } from "../store.ts";
import type { Entry } from "../types.ts";

function isEmptyLedger(data: LedgerData): boolean {
  return data.entries.length === 0
    && data.budgets === undefined
    && data.recurring === undefined
    && data.closedPeriods === undefined
    && data.nextRecurringId === undefined;
}

function importJson(text: string, source: string, ledgerPath: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Could not parse ${source}: ${(error as Error).message}`);
  }
  const imported = parseLedger(source, parsed);
  const noun = `${imported.entries.length} ${imported.entries.length === 1 ? "entry" : "entries"}`;
  const existing = load(ledgerPath);
  if (isEmptyLedger(existing)) {
    if (
      imported.entries.length === 0
      && imported.budgets === undefined
      && imported.recurring === undefined
      && imported.closedPeriods === undefined
    ) {
      return "Imported 0 entries.";
    }
    save(ledgerPath, imported);
    return `Imported ${noun}.`;
  }
  const ids = new Set(existing.entries.map((entry) => entry.id));
  for (const entry of imported.entries) {
    if (ids.has(entry.id)) throw new Error(`Entry id ${entry.id} already exists.`);
    assertPeriodOpen(existing.closedPeriods, entry.date);
    ids.add(entry.id);
  }
  const budgetKeys = new Set((existing.budgets ?? []).map((budget) => `${budget.month}\0${budget.account}`));
  for (const budget of imported.budgets ?? []) {
    const key = `${budget.month}\0${budget.account}`;
    if (budgetKeys.has(key)) throw new Error(`Budget for ${budget.account} in ${budget.month} already exists.`);
    budgetKeys.add(key);
  }
  const recurringIds = new Set((existing.recurring ?? []).map((item) => item.id));
  for (const item of imported.recurring ?? []) {
    if (recurringIds.has(item.id)) throw new Error(`Recurring id ${item.id} already exists.`);
    recurringIds.add(item.id);
  }
  const closedMonths = new Set(existing.closedPeriods ?? []);
  for (const month of imported.closedPeriods ?? []) {
    if (closedMonths.has(month)) throw new Error(`Period ${month} is already closed.`);
    closedMonths.add(month);
  }
  let nextId = Math.max(existing.nextId, imported.nextId);
  for (const entry of imported.entries) {
    if (entry.id >= nextId) nextId = entry.id + 1;
  }
  if (!Number.isSafeInteger(nextId)) throw new Error("The next entry id is too large.");
  const nextRecurring = [existing.nextRecurringId, imported.nextRecurringId].filter((id): id is number => id !== undefined);
  const nextRecurringId = nextRecurring.length === 0 ? undefined : Math.max(...nextRecurring);
  if (nextRecurringId !== undefined && !Number.isSafeInteger(nextRecurringId)) {
    throw new Error("The next recurring id is too large.");
  }
  for (const entry of imported.entries) existing.entries.push(entry);
  if (imported.budgets !== undefined) existing.budgets = [...(existing.budgets ?? []), ...imported.budgets];
  if (imported.recurring !== undefined) existing.recurring = [...(existing.recurring ?? []), ...imported.recurring];
  if (imported.closedPeriods !== undefined) {
    existing.closedPeriods = [...(existing.closedPeriods ?? []), ...imported.closedPeriods].sort();
  }
  existing.nextId = nextId;
  if (nextRecurringId !== undefined) existing.nextRecurringId = nextRecurringId;
  save(ledgerPath, existing);
  return `Imported ${noun}.`;
}

export function importCommand(args: string[], ledgerPath: string): string {
  const csvPath = parseImportPath(args);
  if (!existsSync(csvPath)) throw new Error(`Could not read ${csvPath}: file not found.`);
  if (statSync(csvPath).isDirectory()) {
    throw new Error(`Could not read ${csvPath}: the path is a directory, not a CSV file.`);
  }
  let text: string;
  try {
    text = readFileSync(csvPath, "utf8");
  } catch (error) {
    throw new Error(`Could not read ${csvPath}: ${(error as Error).message}`);
  }
  const body = text.startsWith("\ufeff") ? text.slice(1) : text;
  if (body.trimStart().startsWith("{")) return importJson(body, csvPath, ledgerPath);
  const imported = parseImportedEntries(text, csvPath);
  if (imported.length === 0) return "Imported 0 entries.";
  const data = load(ledgerPath);
  for (const item of imported) assertPeriodOpen(data.closedPeriods, item.date);
  if (!Number.isSafeInteger(data.nextId) || data.nextId < 1) {
    throw new Error("The next entry id is too large.");
  }
  const nextId = data.nextId + imported.length;
  if (!Number.isSafeInteger(nextId)) throw new Error("The next entry id is too large.");
  let id = data.nextId;
  for (const item of imported) {
    const entry: Entry = {
      id,
      date: item.date,
      description: item.description,
      postings: item.postings,
    };
    data.entries.push(entry);
    id += 1;
  }
  data.nextId = nextId;
  save(ledgerPath, data);
  return `Imported ${imported.length} ${imported.length === 1 ? "entry" : "entries"}.`;
}

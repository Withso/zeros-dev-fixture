import { entryAlertText } from "../budget.ts";
import { UsageError } from "../errors.ts";
import { renderTable } from "../format.ts";
import { parseRecurringAdd, parseRecurringId } from "../input/recurring.ts";
import { entryTotal } from "../ledger.ts";
import { formatAmount } from "../money.ts";
import { assertPeriodOpen } from "../periods.ts";
import { parseMonth } from "../validate/dates.ts";
import { recurringDate } from "../recurring.ts";
import { load, save } from "../store.ts";
import type { Entry, Recurring } from "../types.ts";

function formatRecurring(items: Recurring[]): string {
  if (items.length === 0) return "No recurring entries.";
  const sorted = [...items].sort((left, right) => left.id - right.id);
  return renderTable(
    ["ID", "Day", "Amount", "Description"],
    sorted.map((item) => [
      String(item.id),
      String(item.day),
      formatAmount(entryTotal(item.postings)),
      item.description,
    ]),
    ["left", "right", "right", "left"],
  );
}

function addRecurring(args: string[], path: string): string {
  const input = parseRecurringAdd(args);
  const data = load(path);
  const id = data.nextRecurringId ?? 1;
  const nextRecurringId = id + 1;
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(nextRecurringId)) {
    throw new Error("The next recurring id is too large.");
  }
  const item: Recurring = {
    id,
    day: input.day,
    description: input.description,
    postings: input.postings,
  };
  data.recurring = [...(data.recurring ?? []), item];
  data.nextRecurringId = nextRecurringId;
  save(path, data);
  return `Added recurring #${item.id}: ${item.description} (day ${item.day}, ${formatAmount(entryTotal(item.postings))})`;
}

function removeRecurring(args: string[], path: string): string {
  if (args.length !== 1) throw new UsageError("recurring remove requires a positive id.");
  const id = parseRecurringId(args[0]);
  const data = load(path);
  const items = data.recurring ?? [];
  const item = items.find((candidate) => candidate.id === id);
  if (item === undefined) throw new Error(`No recurring entry with id ${id}.`);
  const remaining = items.filter((candidate) => candidate.id !== id);
  if (remaining.length === 0) delete data.recurring;
  else data.recurring = remaining;
  save(path, data);
  return `Removed recurring #${id}: ${item.description}.`;
}

function applyRecurring(args: string[], path: string): string {
  if (args.length !== 1) throw new UsageError("recurring apply requires a month (YYYY-MM).");
  const month = parseMonth(args[0]);
  const data = load(path);
  const templates = data.recurring ?? [];
  if (templates.length === 0) return "No recurring entries.";
  assertPeriodOpen(data.closedPeriods, recurringDate(month, 1));
  const lines: string[] = [];
  let changed = false;
  for (const template of templates) {
    const applied = data.entries.some(
      (entry) => entry.recurringId === template.id && entry.date.slice(0, 7) === month,
    );
    if (applied) {
      lines.push(`Skipped recurring #${template.id}: already applied for ${month}.`);
      continue;
    }
    const nextId = data.nextId + 1;
    if (!Number.isSafeInteger(data.nextId) || data.nextId < 1 || !Number.isSafeInteger(nextId)) {
      throw new Error("The next entry id is too large.");
    }
    const entry: Entry = {
      id: data.nextId,
      date: recurringDate(month, template.day),
      description: template.description,
      postings: template.postings.map((posting) => ({ ...posting })),
      recurringId: template.id,
    };
    data.entries.push(entry);
    data.nextId = nextId;
    changed = true;
    lines.push(
      `Applied #${entry.id} from recurring #${template.id}: ${entry.description} (${entry.date}, ${formatAmount(entryTotal(entry.postings))})`,
    );
    const alerts = entryAlertText(data.entries, data.budgets, entry);
    if (alerts !== "") lines.push(alerts);
  }
  if (changed) save(path, data);
  return lines.join("\n");
}

export function recurringCommand(args: string[], path: string): string {
  const [subcommand = "list", ...rest] = args;
  if (subcommand === "list") {
    if (rest.length > 0) throw new UsageError("recurring list takes no arguments.");
    return formatRecurring(load(path).recurring ?? []);
  }
  if (subcommand === "add") return addRecurring(rest, path);
  if (subcommand === "remove") return removeRecurring(rest, path);
  if (subcommand === "apply") return applyRecurring(rest, path);
  throw new UsageError(`Unknown recurring command "${subcommand}".`);
}

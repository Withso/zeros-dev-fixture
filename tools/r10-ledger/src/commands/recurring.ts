import { splitFlag } from "../args.ts";
import { entryAlertText } from "../budget.ts";
import { parseDay, parseMonth } from "../dates.ts";
import { parseDescription } from "../text.ts";
import { UsageError } from "../errors.ts";
import { renderTable } from "../format.ts";
import { buildPostings, entryTotal, type PostingInput } from "../ledger.ts";
import { formatAmount } from "../money.ts";
import { assertPeriodOpen } from "../periods.ts";
import { recurringDate } from "../recurring.ts";
import { load, save } from "../store.ts";
import type { Entry, Recurring } from "../types.ts";

interface RecurringInput {
  day: number;
  description: string;
  postings: ReturnType<typeof buildPostings>;
}

function parseRecurringAdd(args: string[]): RecurringInput {
  if (args.length === 0) {
    throw new UsageError("recurring add requires a day, a description, and balanced postings.");
  }
  if (!args[0].startsWith("-")) {
    if (args.length !== 5) {
      throw new UsageError(
        "recurring add requires <day> <description> <debit-account> <credit-account> <amount>.",
      );
    }
    const [day, description, debitAccount, creditAccount, amount] = args;
    return {
      day: parseDay(day),
      description: parseDescription(description),
      postings: buildPostings([
        { side: "debit", account: debitAccount, amount },
        { side: "credit", account: creditAccount, amount },
      ]),
    };
  }

  let day: number | undefined;
  let description: string | undefined;
  const parts: PostingInput[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) throw new UsageError(`Unexpected argument "${arg}".`);
    const { flag, inline } = splitFlag(arg);
    if (flag === "--day") {
      const value = inline !== undefined ? inline : args[++i];
      if (value === undefined || value === "" || (inline === undefined && value.startsWith("--"))) {
        throw new UsageError("--day requires a day from 1 to 31.");
      }
      if (day !== undefined) throw new UsageError("--day may only be given once.");
      day = parseDay(value);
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
    } else if (flag === "--debit" || flag === "--credit") {
      if (inline !== undefined) throw new UsageError(`${flag} requires an account and an amount.`);
      const account = args[++i];
      const amount = args[++i];
      if (
        account === undefined || account.startsWith("--") ||
        amount === undefined || amount.startsWith("--")
      ) {
        throw new UsageError(`${flag} requires an account and an amount.`);
      }
      parts.push({ side: flag === "--debit" ? "debit" : "credit", account, amount });
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  if (day === undefined) throw new UsageError("recurring add requires --day.");
  if (description === undefined) throw new UsageError("recurring add requires --desc.");
  return { day, description: parseDescription(description), postings: buildPostings(parts) };
}

function parseRecurringId(raw: string | undefined): number {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    throw new UsageError("recurring remove requires a positive id.");
  }
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || String(id) !== raw) {
    throw new UsageError("recurring remove requires a positive id.");
  }
  return id;
}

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

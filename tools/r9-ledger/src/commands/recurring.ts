import { splitFlag } from "../args.ts";
import { entryAlertText } from "../budget.ts";
import { formatMoney, parseCurrency, takeOption } from "../currency.ts";
import { UsageError } from "../errors.ts";
import { renderTable } from "../format.ts";
import { buildPostings, entryTotal, type PostingInput } from "../ledger.ts";
import { formatAmount } from "../money.ts";
import { assertPeriodOpen } from "../periods.ts";
import { occurrences } from "../recurring.ts";
import { load, save } from "../store.ts";
import type { Entry, Recurring } from "../types.ts";
import { parseDate } from "../dates.ts";
import { parseDescription } from "../text.ts";

interface RecurringInput {
  frequency: Recurring["frequency"];
  start: string;
  description: string;
  postings: ReturnType<typeof buildPostings>;
}

function parseFrequency(raw: string): Recurring["frequency"] {
  if (raw === "monthly" || raw === "weekly") return raw;
  throw new UsageError(`Invalid frequency "${raw}". Use monthly or weekly.`);
}

function parseRecurringAdd(args: string[]): RecurringInput {
  if (args.length === 0) {
    throw new UsageError("recurring add requires monthly or weekly, a start date, a description, and balanced postings.");
  }
  if (!args[0].startsWith("-")) {
    if (args.length !== 6) {
      throw new UsageError(
        "recurring add requires <monthly|weekly> <start> <description> <debit-account> <credit-account> <amount>.",
      );
    }
    const [frequency, start, description, debitAccount, creditAccount, amount] = args;
    return {
      frequency: parseFrequency(frequency),
      start: parseDate(start),
      description: parseDescription(description),
      postings: buildPostings([
        { side: "debit", account: debitAccount, amount },
        { side: "credit", account: creditAccount, amount },
      ]),
    };
  }

  let frequency: Recurring["frequency"] | undefined;
  let start: string | undefined;
  let description: string | undefined;
  const parts: PostingInput[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) throw new UsageError(`Unexpected argument "${arg}".`);
    const { flag, inline } = splitFlag(arg);
    if (flag === "--every") {
      const value = inline !== undefined ? inline : args[++i];
      if (value === undefined || value === "" || (inline === undefined && value.startsWith("--"))) {
        throw new UsageError("--every requires monthly or weekly.");
      }
      if (frequency !== undefined) throw new UsageError("--every may only be given once.");
      frequency = parseFrequency(value);
    } else if (flag === "--start") {
      const value = inline !== undefined ? inline : args[++i];
      if (value === undefined || value === "" || (inline === undefined && value.startsWith("--"))) {
        throw new UsageError("--start requires YYYY-MM-DD.");
      }
      if (start !== undefined) throw new UsageError("--start may only be given once.");
      start = value;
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
  if (frequency === undefined) throw new UsageError("recurring add requires --every.");
  if (start === undefined) throw new UsageError("recurring add requires --start.");
  if (description === undefined) throw new UsageError("recurring add requires --desc.");
  return {
    frequency,
    start: parseDate(start),
    description: parseDescription(description),
    postings: buildPostings(parts),
  };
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
    ["ID", "Every", "Start", "Amount", "Description"],
    sorted.map((item) => [
      String(item.id),
      item.frequency,
      item.start,
      formatAmount(entryTotal(item.postings)),
      item.description,
    ]),
    ["left", "left", "left", "right", "left"],
  );
}

function addRecurring(args: string[], path: string): string {
  const currencyArg = takeOption(args, "--currency", "--currency requires a three-letter code.");
  const input = parseRecurringAdd(currencyArg.rest);
  const currency = currencyArg.value === undefined ? undefined : parseCurrency(currencyArg.value);
  const data = load(path);
  const id = data.nextRecurringId ?? 1;
  const nextRecurringId = id + 1;
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(nextRecurringId)) {
    throw new Error("The next recurring id is too large.");
  }
  const item: Recurring = {
    id,
    frequency: input.frequency,
    start: input.start,
    description: input.description,
    postings: input.postings,
  };
  if (currency !== undefined) item.currency = currency;
  data.recurring = [...(data.recurring ?? []), item];
  data.nextRecurringId = nextRecurringId;
  save(path, data);
  const amount = formatMoney(formatAmount(entryTotal(item.postings)), item.currency);
  return `Added recurring #${item.id}: ${item.description} (${item.frequency} from ${item.start}, ${amount})`;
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

function parseUntil(args: string[]): string {
  if (args.length === 1 && !args[0].startsWith("--")) return parseDate(args[0]);
  let until: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--until" || arg.startsWith("--until=")) {
      const value = arg === "--until" ? args[++i] : arg.slice("--until=".length);
      if (value === undefined || value === "" || (arg === "--until" && value.startsWith("--"))) {
        throw new UsageError("--until requires YYYY-MM-DD.");
      }
      if (until !== undefined) throw new UsageError("--until may only be given once.");
      until = parseDate(value);
    } else {
      throw new UsageError("recurring apply requires a date (YYYY-MM-DD).");
    }
  }
  if (until === undefined) throw new UsageError("recurring apply requires a date (YYYY-MM-DD).");
  return until;
}

function applyRecurring(args: string[], path: string): string {
  const until = parseUntil(args);
  const data = load(path);
  const templates = data.recurring ?? [];
  if (templates.length === 0) return "No recurring entries.";
  const due: Array<{ template: Recurring; date: string; posted: boolean }> = [];
  for (const template of templates) {
    for (const date of occurrences(template, until)) {
      const posted = data.entries.some((entry) => entry.recurringId === template.id && entry.date === date);
      due.push({ template, date, posted });
    }
  }
  due.sort((left, right) => {
    if (left.date < right.date) return -1;
    if (left.date > right.date) return 1;
    return left.template.id - right.template.id;
  });
  if (due.length === 0) return `No recurring entries to apply through ${until}.`;
  for (const item of due) {
    if (!item.posted) assertPeriodOpen(data.closedPeriods, item.date);
  }
  const lines: string[] = [];
  let changed = false;
  for (const item of due) {
    if (item.posted) {
      lines.push(`Skipped recurring #${item.template.id} on ${item.date}: already applied.`);
      continue;
    }
    const nextId = data.nextId + 1;
    if (!Number.isSafeInteger(data.nextId) || data.nextId < 1 || !Number.isSafeInteger(nextId)) {
      throw new Error("The next entry id is too large.");
    }
    const entry: Entry = {
      id: data.nextId,
      date: item.date,
      description: item.template.description,
      postings: item.template.postings.map((posting) => ({ ...posting })),
      recurringId: item.template.id,
    };
    if (item.template.currency !== undefined) entry.currency = item.template.currency;
    data.entries.push(entry);
    data.nextId = nextId;
    changed = true;
    const amount = formatMoney(formatAmount(entryTotal(entry.postings)), entry.currency);
    lines.push(
      `Applied #${entry.id} from recurring #${item.template.id}: ${entry.description} (${entry.date}, ${amount})`,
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

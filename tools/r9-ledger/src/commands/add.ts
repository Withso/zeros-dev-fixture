import { splitFlag } from "../args.ts";
import { entryAlertText } from "../budget.ts";
import { formatMoney, parseCurrency, takeOption } from "../currency.ts";
import { UsageError } from "../errors.ts";
import { buildPostings, entryTotal, type PostingInput } from "../ledger.ts";
import { formatAmount } from "../money.ts";
import { load, save } from "../store.ts";
import type { Entry } from "../types.ts";
import { parseDate } from "../dates.ts";
import { assertPeriodOpen } from "../periods.ts";
import { takeTags } from "../tags.ts";
import { parseDescription } from "../text.ts";

export function parseAddArgs(args: string[]): { date: string; description: string; postings: ReturnType<typeof buildPostings> } {
  if (args.length === 0) {
    throw new UsageError("add requires a date, a description, and balanced postings.");
  }
  if (!args[0].startsWith("-")) {
    if (args.length !== 5) {
      throw new UsageError(
        "add requires <date> <description> <debit-account> <credit-account> <amount>. Run help for entries with more than two postings.",
      );
    }
    const [date, description, debitAccount, creditAccount, amount] = args;
    return {
      date: parseDate(date),
      description: parseDescription(description),
      postings: buildPostings([
        { side: "debit", account: debitAccount, amount },
        { side: "credit", account: creditAccount, amount },
      ]),
    };
  }

  let date: string | undefined;
  let description: string | undefined;
  const parts: PostingInput[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) throw new UsageError(`Unexpected argument "${arg}".`);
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
  if (date === undefined) throw new UsageError("add requires --date.");
  if (description === undefined) throw new UsageError("add requires --desc.");
  return { date: parseDate(date), description: parseDescription(description), postings: buildPostings(parts) };
}

export function addCommand(args: string[], path: string): string {
  const tagged = takeTags(args);
  const currencyArg = takeOption(tagged.rest, "--currency", "--currency requires a three-letter code.");
  const input = parseAddArgs(currencyArg.rest);
  const currency = currencyArg.value === undefined ? undefined : parseCurrency(currencyArg.value);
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
  if (currency !== undefined) entry.currency = currency;
  if (tagged.tags.length > 0) entry.tags = tagged.tags;
  data.entries.push(entry);
  data.nextId = nextId;
  save(path, data);
  const amount = formatMoney(formatAmount(entryTotal(entry.postings)), entry.currency);
  const labels = entry.tags === undefined ? "" : ` [${entry.tags.join(", ")}]`;
  const summary = `Added #${entry.id}: ${entry.description} (${entry.date}, ${amount})${labels}`;
  const alerts = entryAlertText(data.entries, data.budgets, entry);
  return alerts === "" ? summary : `${summary}\n${alerts}`;
}

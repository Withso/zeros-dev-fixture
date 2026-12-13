import { optionValue } from "../args.ts";
import { parseMonth } from "../dates.ts";
import { UsageError } from "../errors.ts";
import { formatAmount } from "../money.ts";
import { accountKind, planClose } from "../periods.ts";
import { load, save } from "../store.ts";
import { parseAccount } from "../text.ts";
import type { Entry } from "../types.ts";

const DEFAULT_EQUITY = "Equity:Retained";

function parseCloseArgs(args: string[]): { month: string; equity: string } {
  let month: string | undefined;
  let equity: string | undefined;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--equity" || arg.startsWith("--equity=")) {
      const { value, next } = optionValue(args, i, "--equity", "--equity requires an account.");
      if (equity !== undefined) throw new UsageError("--equity may only be given once.");
      equity = parseAccount(value);
      i = next;
    } else if (arg.startsWith("--")) {
      throw new UsageError(`Unexpected argument "${arg}".`);
    } else {
      positionals.push(arg);
    }
  }
  if (positionals.length > 1) throw new UsageError("close-period takes a single month (YYYY-MM).");
  if (positionals.length === 1) month = parseMonth(positionals[0]);
  if (month === undefined) throw new UsageError("close-period requires a month (YYYY-MM).");
  const account = equity ?? DEFAULT_EQUITY;
  if (accountKind(account) !== undefined) {
    throw new UsageError("The equity account cannot be an income or expense account.");
  }
  return { month, equity: account };
}

export function closePeriodCommand(args: string[], path: string): string {
  const { month, equity } = parseCloseArgs(args);
  const data = load(path);
  const closed = data.closedPeriods ?? [];
  if (closed.includes(month)) throw new Error(`Period ${month} is already closed.`);
  const later = closed.find((period) => period > month);
  if (later !== undefined) throw new Error(`Period ${later} is already closed.`);
  const plan = planClose(data.entries, month, equity);
  let entryId: number | undefined;
  if (plan !== undefined) {
    const nextId = data.nextId + 1;
    if (!Number.isSafeInteger(data.nextId) || data.nextId < 1 || !Number.isSafeInteger(nextId)) {
      throw new Error("The next entry id is too large.");
    }
    const entry: Entry = {
      id: data.nextId,
      date: plan.date,
      description: plan.description,
      postings: plan.postings,
    };
    data.entries.push(entry);
    data.nextId = nextId;
    entryId = entry.id;
  }
  data.closedPeriods = [...closed, month].sort();
  save(path, data);
  if (plan === undefined || entryId === undefined) {
    return `Closed ${month}. No income or expense balances to move.`;
  }
  const amount = formatAmount(Math.abs(plan.netIncome));
  if (plan.netIncome > 0) return `Closed ${month} (#${entryId}): net income ${amount} to ${equity}.`;
  if (plan.netIncome < 0) return `Closed ${month} (#${entryId}): net loss ${amount} to ${equity}.`;
  return `Closed ${month} (#${entryId}): net income 0.00.`;
}

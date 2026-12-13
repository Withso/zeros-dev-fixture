import { assertNativeOrRates, ratesFromArg, takeOption } from "../currency.ts";
import { UsageError } from "../errors.ts";
import { monthEnd, parseMonth } from "../dates.ts";
import { carryBalances, earliestUnclosedMonth, formatClose } from "../periods.ts";
import { load, save } from "../store.ts";

function parseCloseArgs(args: string[]): string {
  if (args.length !== 1 || args[0].startsWith("--")) {
    throw new UsageError("close-period requires a month (YYYY-MM).");
  }
  return parseMonth(args[0]);
}

export function closePeriodCommand(args: string[], path: string): string {
  const ratesArg = takeOption(args, "--rates", "--rates requires a path.");
  const month = parseCloseArgs(ratesArg.rest);
  const rates = ratesFromArg(ratesArg.value);
  const data = load(path);
  const closed = data.closedPeriods ?? [];
  if (closed.some((period) => period.month === month)) {
    throw new Error(`Period ${month} is already closed.`);
  }
  const later = closed.map((period) => period.month).filter((item) => item > month).sort()[0];
  if (later !== undefined) throw new Error(`Period ${later} is already closed.`);
  const earlier = earliestUnclosedMonth(data.entries, closed, month);
  if (earlier !== undefined) throw new Error(`Close ${earlier} before ${month}.`);
  const end = monthEnd(month);
  assertNativeOrRates(data.entries.filter((entry) => entry.date <= end), rates);
  const balances = carryBalances(data.entries, month, rates);
  data.closedPeriods = [...closed, { month, balances }].sort((left, right) =>
    left.month < right.month ? -1 : left.month > right.month ? 1 : 0,
  );
  save(path, data);
  return formatClose(month, balances, rates?.base);
}

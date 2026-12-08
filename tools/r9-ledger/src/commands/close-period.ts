import { UsageError } from "../errors.ts";
import { carryBalances, earliestUnclosedMonth, formatClose } from "../periods.ts";
import { load, save } from "../store.ts";
import { parseMonth } from "../dates.ts";

function parseCloseArgs(args: string[]): string {
  if (args.length !== 1 || args[0].startsWith("--")) {
    throw new UsageError("close-period requires a month (YYYY-MM).");
  }
  return parseMonth(args[0]);
}

export function closePeriodCommand(args: string[], path: string): string {
  const month = parseCloseArgs(args);
  const data = load(path);
  const closed = data.closedPeriods ?? [];
  if (closed.some((period) => period.month === month)) {
    throw new Error(`Period ${month} is already closed.`);
  }
  const later = closed.map((period) => period.month).filter((item) => item > month).sort()[0];
  if (later !== undefined) throw new Error(`Period ${later} is already closed.`);
  const earlier = earliestUnclosedMonth(data.entries, closed, month);
  if (earlier !== undefined) throw new Error(`Close ${earlier} before ${month}.`);
  const balances = carryBalances(data.entries, month);
  data.closedPeriods = [...closed, { month, balances }].sort((left, right) =>
    left.month < right.month ? -1 : left.month > right.month ? 1 : 0,
  );
  save(path, data);
  return formatClose(month, balances);
}

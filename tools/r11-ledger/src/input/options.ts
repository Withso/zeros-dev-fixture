import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { parseDate, parseMonth } from "../validate/index.ts";

export function parseAsOf(args: string[]): string | undefined {
  let asOf: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--as-of" || arg.startsWith("--as-of=")) {
      const { value, next } = optionValue(args, i, "--as-of", "--as-of requires YYYY-MM-DD.");
      if (asOf !== undefined) throw new UsageError("--as-of may only be given once.");
      asOf = parseDate(value);
      i = next;
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  return asOf;
}

export function parseExportMonth(args: string[]): string | undefined {
  let month: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--month" || arg.startsWith("--month=")) {
      const { value, next } = optionValue(args, i, "--month", "--month requires YYYY-MM.");
      if (month !== undefined) throw new UsageError("--month may only be given once.");
      month = parseMonth(value);
      i = next;
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  return month;
}

export function parseReportMonth(args: string[]): string {
  let month: string | undefined;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--month" || arg.startsWith("--month=")) {
      const { value, next } = optionValue(args, i, "--month", "--month requires YYYY-MM.");
      if (month !== undefined) throw new UsageError("--month may only be given once.");
      month = parseMonth(value);
      i = next;
    } else if (arg.startsWith("--")) {
      throw new UsageError(`Unexpected argument "${arg}".`);
    } else {
      positionals.push(arg);
    }
  }
  if (positionals.length > 1 || (positionals.length === 1 && month !== undefined)) {
    throw new UsageError("report takes a single month (YYYY-MM).");
  }
  if (positionals.length === 1) month = parseMonth(positionals[0]);
  if (month === undefined) throw new UsageError("report requires a month (YYYY-MM).");
  return month;
}

import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { formatReport } from "../format.ts";
import { load } from "../store.ts";
import { parseMonth } from "../validate.ts";

export function reportCommand(args: string[], path: string): string {
  const month = parseReportMonth(args);
  return formatReport(month, load(path).entries);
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

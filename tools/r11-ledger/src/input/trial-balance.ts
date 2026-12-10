import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { parseDate } from "../validate/dates.ts";

export function parseTrialDate(args: string[]): string {
  let asOf: string | undefined;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--as-of" || arg.startsWith("--as-of=")) {
      const { value, next } = optionValue(args, i, "--as-of", "--as-of requires YYYY-MM-DD.");
      if (asOf !== undefined) throw new UsageError("--as-of may only be given once.");
      asOf = parseDate(value);
      i = next;
    } else if (arg.startsWith("--")) {
      throw new UsageError(`Unexpected argument "${arg}".`);
    } else {
      positionals.push(arg);
    }
  }
  if (positionals.length > 1 || (positionals.length === 1 && asOf !== undefined)) {
    throw new UsageError("trial-balance takes a single date (YYYY-MM-DD).");
  }
  if (positionals.length === 1) asOf = parseDate(positionals[0]);
  if (asOf === undefined) throw new UsageError("trial-balance requires a date (YYYY-MM-DD).");
  return asOf;
}

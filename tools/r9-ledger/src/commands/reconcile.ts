import { existsSync, readFileSync, statSync } from "node:fs";
import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { parseDate } from "../dates.ts";
import { parseStorePath } from "../paths.ts";
import { formatReconcile, ledgerLines, matchLines, parseStatement } from "../reconcile.ts";
import { load } from "../store.ts";
import { parseAccount } from "../text.ts";

export function reconcileCommand(args: string[], ledgerPath: string): string {
  let from: string | undefined;
  let to: string | undefined;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--from" || arg.startsWith("--from=")) {
      const { value, next } = optionValue(args, i, "--from", "--from requires YYYY-MM-DD.");
      if (from !== undefined) throw new UsageError("--from may only be given once.");
      from = parseDate(value);
      i = next;
    } else if (arg === "--to" || arg.startsWith("--to=")) {
      const { value, next } = optionValue(args, i, "--to", "--to requires YYYY-MM-DD.");
      if (to !== undefined) throw new UsageError("--to may only be given once.");
      to = parseDate(value);
      i = next;
    } else if (arg.startsWith("--")) {
      throw new UsageError(`Unexpected argument "${arg}".`);
    } else {
      positionals.push(arg);
    }
  }
  if (positionals.length !== 2) throw new UsageError("reconcile requires <account> <statement.csv>.");
  if (from !== undefined && to !== undefined && from > to) {
    throw new UsageError("--from cannot be after --to.");
  }
  const account = parseAccount(positionals[0]);
  const csvPath = parseStorePath(positionals[1], "statement");
  if (!existsSync(csvPath)) throw new Error(`Could not read ${csvPath}: file not found.`);
  if (statSync(csvPath).isDirectory()) {
    throw new Error(`Could not read ${csvPath}: the path is a directory, not a CSV file.`);
  }
  let text: string;
  try {
    text = readFileSync(csvPath, "utf8");
  } catch (error) {
    throw new Error(`Could not read ${csvPath}: ${(error as Error).message}`);
  }
  const statement = parseStatement(text, csvPath).filter((line) => {
    if (from !== undefined && line.date < from) return false;
    if (to !== undefined && line.date > to) return false;
    return true;
  });
  const ledger = ledgerLines(load(ledgerPath).entries, account, from, to);
  return formatReconcile(matchLines(ledger, statement));
}

import { existsSync, readFileSync, statSync } from "node:fs";
import { parseReconcileArgs } from "../input/reconcile.ts";
import { formatReconcile, ledgerLines, matchLines, parseStatement } from "../reconcile.ts";
import { load } from "../store.ts";

export function reconcileCommand(args: string[], ledgerPath: string): string {
  const query = parseReconcileArgs(args);
  if (!existsSync(query.csvPath)) throw new Error(`Could not read ${query.csvPath}: file not found.`);
  if (statSync(query.csvPath).isDirectory()) {
    throw new Error(`Could not read ${query.csvPath}: the path is a directory, not a CSV file.`);
  }
  let text: string;
  try {
    text = readFileSync(query.csvPath, "utf8");
  } catch (error) {
    throw new Error(`Could not read ${query.csvPath}: ${(error as Error).message}`);
  }
  const statement = parseStatement(text, query.csvPath).filter((line) => {
    if (query.from !== undefined && line.date < query.from) return false;
    if (query.to !== undefined && line.date > query.to) return false;
    return true;
  });
  const ledger = ledgerLines(load(ledgerPath).entries, query.account, query.from, query.to);
  return formatReconcile(matchLines(ledger, statement));
}

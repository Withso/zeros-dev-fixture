import { existsSync, readFileSync, statSync } from "node:fs";
import { parseImportedEntries } from "../csv.ts";
import { assertPeriodOpen } from "../periods.ts";
import { UsageError } from "../errors.ts";
import { parseStorePath } from "../paths.ts";
import { load, save } from "../store.ts";
import type { Entry } from "../types.ts";

export function importCommand(args: string[], ledgerPath: string): string {
  if (args.length !== 1) throw new UsageError("import requires a CSV file.");
  const csvPath = parseStorePath(args[0], "import");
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
  const imported = parseImportedEntries(text, csvPath);
  if (imported.length === 0) return "Imported 0 entries.";
  const data = load(ledgerPath);
  for (const item of imported) assertPeriodOpen(data.closedPeriods, item.date);
  if (!Number.isSafeInteger(data.nextId) || data.nextId < 1) {
    throw new Error("The next entry id is too large.");
  }
  const nextId = data.nextId + imported.length;
  if (!Number.isSafeInteger(nextId)) throw new Error("The next entry id is too large.");
  let id = data.nextId;
  for (const item of imported) {
    const entry: Entry = {
      id,
      date: item.date,
      description: item.description,
      postings: item.postings,
    };
    data.entries.push(entry);
    id += 1;
  }
  data.nextId = nextId;
  save(ledgerPath, data);
  return `Imported ${imported.length} ${imported.length === 1 ? "entry" : "entries"}.`;
}

import { existsSync, readFileSync, statSync } from "node:fs";
import { parseImportedEntries } from "../csv.ts";
import { UsageError } from "../errors.ts";
import { assertPeriodOpen, blockingMonth } from "../periods.ts";
import { load, save } from "../store.ts";
import { parseStorePath } from "../paths.ts";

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
  const existing = new Map(data.entries.map((entry) => [entry.id, entry]));
  for (const entry of imported) {
    const previous = existing.get(entry.id);
    if (previous !== undefined) {
      const locked = blockingMonth(data.closedPeriods, previous.date);
      if (locked === previous.date.slice(0, 7)) {
        throw new Error(`Entry #${previous.id} is in closed period ${locked} and cannot be edited.`);
      }
      if (locked !== undefined) throw new Error(`Period ${locked} is already closed.`);
      throw new Error(`Entry id ${entry.id} already exists.`);
    }
    assertPeriodOpen(data.closedPeriods, entry.date);
    existing.set(entry.id, entry);
  }
  let nextId = data.nextId;
  for (const entry of imported) {
    data.entries.push(entry);
    if (entry.id >= nextId) nextId = entry.id + 1;
  }
  if (!Number.isSafeInteger(nextId)) throw new Error("The next entry id is too large.");
  data.nextId = nextId;
  save(ledgerPath, data);
  return `Imported ${imported.length} ${imported.length === 1 ? "entry" : "entries"}.`;
}

import { existsSync, readFileSync, statSync } from "node:fs";
import { parseTodoCsv } from "../csv.ts";
import { ok, type RunOptions, type RunResult } from "../result.ts";
import { load, save, type Todo } from "../store.ts";
import { parseImportPath } from "../validate.ts";

export function importCommand(args: string[], file: string, options: RunOptions = {}): RunResult {
  const csvPath = parseImportPath(args);
  const records = readTodoCsv(csvPath);
  const data = load(file);
  if (records.length === 0) return ok("Imported 0 todos.");
  if (!idsAvailable(data.nextId, records.length)) {
    throw new Error("Not enough todo ids are available to import all rows.");
  }
  const createdAt = new Date().toISOString();
  const added: Todo[] = [];
  for (const record of records) {
    const todo: Todo = {
      id: data.nextId++,
      text: record.text,
      done: record.done,
      tags: record.tags,
      due: record.due,
      priority: record.priority,
      createdAt,
    };
    data.todos.push(todo);
    added.push(todo);
  }
  save(file, data);
  const noun = records.length === 1 ? "todo" : "todos";
  const summary = `Imported ${records.length} ${noun}.`;
  if (!options.verbose || added.length === 0) return ok(summary);
  const lines = added.map((todo) => {
    const tagPart = todo.tags.length ? ` [${todo.tags.join(", ")}]` : "";
    const duePart = todo.due ? ` due ${todo.due}` : "";
    return `#${todo.id}: ${todo.text}${tagPart}${duePart}`;
  });
  return ok(`${summary}\n${lines.join("\n")}`);
}

function readTodoCsv(path: string) {
  if (!existsSync(path)) throw new Error(`Cannot read CSV file ${path}: file does not exist.`);
  if (statSync(path).isDirectory()) throw new Error(`Cannot read CSV file ${path}: the path is a directory.`);
  const bytes = readFileSync(path);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`Cannot read CSV file ${path}: input must be valid UTF-8.`);
  }
  try {
    return parseTodoCsv(text);
  } catch (err) {
    throw new Error(`Invalid CSV file ${path}: ${(err as Error).message}`);
  }
}

function idsAvailable(nextId: number, count: number): boolean {
  if (!Number.isSafeInteger(nextId) || nextId < 1) return false;
  if (!Number.isSafeInteger(count) || count < 1) return false;
  // Subtract before adding so a sum near the safe-integer ceiling cannot wrap.
  return nextId <= Number.MAX_SAFE_INTEGER - (count - 1);
}

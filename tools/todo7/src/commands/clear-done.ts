import { ok, type RunOptions, type RunResult } from "../result.ts";
import { load, save, type Todo } from "../store.ts";
import { parseNoArgs } from "../validate.ts";

export function clearDoneCommand(args: string[], file: string, options: RunOptions = {}): RunResult {
  parseNoArgs("clear-done", args);
  const data = load(file);
  const removed: Todo[] = [];
  const kept: Todo[] = [];
  for (const todo of data.todos) {
    if (todo.done) removed.push(todo);
    else kept.push(todo);
  }
  if (removed.length > 0) {
    data.todos = kept;
    save(file, data);
  }
  const noun = removed.length === 1 ? "todo" : "todos";
  const summary = `Cleared ${removed.length} completed ${noun}.`;
  if (!options.verbose) return ok(summary);
  const lines = removed.map((todo) => `#${todo.id}: ${todo.text}`);
  const detail = lines.length ? `\n${lines.join("\n")}` : "";
  return ok(`${summary}${detail}\nstore: ${file}`);
}

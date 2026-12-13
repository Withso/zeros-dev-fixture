import { formatTodoTable } from "../format.ts";
import { ok, type RunOptions, type RunResult } from "../result.ts";
import { load } from "../store.ts";
import { parseSearchArgs } from "../validate.ts";

export function searchCommand(args: string[], file: string, options: RunOptions): RunResult {
  const query = parseSearchArgs(args);
  const needle = query.text.toLowerCase();
  const dueBefore = query.dueBefore;
  let todos = load(file).todos.filter((todo) => todo.text.toLowerCase().includes(needle));
  if (query.tags.length) {
    todos = todos.filter((todo) => {
      const have = new Set(todo.tags.map((tag) => tag.toLowerCase()));
      return query.tags.every((tag) => have.has(tag.toLowerCase()));
    });
  }
  if (dueBefore) todos = todos.filter((todo) => todo.due !== null && todo.due < dueBefore);
  const table = formatTodoTable(todos, { verbose: options.verbose });
  if (!options.verbose) return ok(table);
  return ok(`${table}\nstore: ${file}`);
}

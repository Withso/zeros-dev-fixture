import { resolveToday } from "../dates.ts";
import { formatTodoTable } from "../format.ts";
import { ok, type RunOptions, type RunResult } from "../result.ts";
import { load } from "../store.ts";
import { parseListArgs } from "../validate.ts";

export function listCommand(args: string[], file: string, options: RunOptions): RunResult {
  const query = parseListArgs(args);
  const today = query.overdue ? resolveToday(options.today) : undefined;
  let todos = load(file).todos;
  if (query.status === "--pending") todos = todos.filter((todo) => !todo.done);
  if (query.status === "--done") todos = todos.filter((todo) => todo.done);
  if (query.tags.length) {
    todos = todos.filter((todo) => {
      const have = new Set(todo.tags.map((tag) => tag.toLowerCase()));
      return query.tags.every((tag) => have.has(tag.toLowerCase()));
    });
  }
  if (today) todos = todos.filter((todo) => !todo.done && todo.due !== null && todo.due < today);
  if (query.dueBefore) todos = todos.filter((todo) => todo.due !== null && todo.due < query.dueBefore);
  if (query.dueOn) todos = todos.filter((todo) => todo.due === query.dueOn);
  if (query.dueAfter) todos = todos.filter((todo) => todo.due !== null && todo.due > query.dueAfter);
  const table = formatTodoTable(todos, { verbose: options.verbose });
  if (!options.verbose) return ok(table);
  return ok(`${table}\nstore: ${file}`);
}

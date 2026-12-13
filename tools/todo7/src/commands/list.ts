import { resolveToday } from "../dates.ts";
import { formatTodoTable } from "../format.ts";
import { ok, type RunOptions, type RunResult } from "../result.ts";
import { load, type Priority, type Todo } from "../store.ts";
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
  if (query.priority) todos = todos.filter((todo) => todo.priority === query.priority);
  if (query.sort === "priority") todos = sortByPriority(todos);
  const table = formatTodoTable(todos, { verbose: options.verbose });
  if (!options.verbose) return ok(table);
  return ok(`${table}\nstore: ${file}`);
}

const PRIORITY_RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

function sortByPriority(todos: Todo[]): Todo[] {
  return todos
    .map((todo, index) => ({ todo, index }))
    .sort((left, right) => {
      const byPriority = PRIORITY_RANK[left.todo.priority] - PRIORITY_RANK[right.todo.priority];
      return byPriority === 0 ? left.index - right.index : byPriority;
    })
    .map((item) => item.todo);
}

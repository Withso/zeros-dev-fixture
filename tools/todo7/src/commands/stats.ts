import { resolveToday } from "../dates.ts";
import { ok, type RunOptions, type RunResult } from "../result.ts";
import { load, type Todo } from "../store.ts";
import { parseNoArgs } from "../validate.ts";

export function statsCommand(args: string[], file: string, options: RunOptions): RunResult {
  parseNoArgs("stats", args);
  const body = formatStats(load(file).todos, resolveToday(options.today), Boolean(options.verbose));
  if (!options.verbose) return ok(body);
  return ok(`${body}\nstore: ${file}`);
}

export function formatStats(todos: Todo[], today: string, verbose = false): string {
  let pending = 0;
  let done = 0;
  let overdue = 0;
  const overdueTodos: Todo[] = [];
  const tags = new Map<string, { label: string; count: number; ids: number[] }>();
  for (const todo of todos) {
    if (todo.done) done++;
    else pending++;
    if (!todo.done && todo.due !== null && todo.due < today) {
      overdue++;
      overdueTodos.push(todo);
    }
    const seen = new Set<string>();
    for (const tag of todo.tags) {
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const current = tags.get(key);
      if (current) {
        current.count++;
        current.ids.push(todo.id);
      } else tags.set(key, { label: tag, count: 1, ids: [todo.id] });
    }
  }
  const lines = [
    `Total: ${todos.length}`,
    `Pending: ${pending}`,
    `Done: ${done}`,
    `Overdue: ${overdue}`,
    "Tags:",
  ];
  if (tags.size === 0) lines.push("  (none)");
  else for (const { label, count } of tags.values()) lines.push(`  ${label}: ${count}`);
  if (!verbose) return lines.join("\n");
  lines.push("Overdue todos:");
  if (overdueTodos.length === 0) lines.push("  (none)");
  else for (const todo of overdueTodos) lines.push(`  #${todo.id} ${todo.text}`);
  lines.push("Tag members:");
  if (tags.size === 0) lines.push("  (none)");
  else for (const { label, ids } of tags.values()) lines.push(`  ${label}: ${ids.map((id) => `#${id}`).join(", ")}`);
  return lines.join("\n");
}

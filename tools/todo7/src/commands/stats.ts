import { resolveToday } from "../dates.ts";
import { ok, type RunOptions, type RunResult } from "../result.ts";
import { load, type Todo } from "../store.ts";
import { parseNoArgs } from "../validate.ts";

export function statsCommand(args: string[], file: string, options: RunOptions): RunResult {
  parseNoArgs("stats", args);
  return ok(formatStats(load(file).todos, resolveToday(options.today)));
}

export function formatStats(todos: Todo[], today: string): string {
  let pending = 0;
  let done = 0;
  let overdue = 0;
  const tags = new Map<string, { label: string; count: number }>();
  for (const todo of todos) {
    if (todo.done) done++;
    else pending++;
    if (!todo.done && todo.due !== null && todo.due < today) overdue++;
    const seen = new Set<string>();
    for (const tag of todo.tags) {
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const current = tags.get(key);
      if (current) current.count++;
      else tags.set(key, { label: tag, count: 1 });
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
  return lines.join("\n");
}

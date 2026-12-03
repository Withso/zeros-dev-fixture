import type { Todo } from "./store.ts";

export function formatTable(todos: Todo[]): string {
  if (todos.length === 0) return "No todos.";
  const headers = ["ID", "Done", "Task"];
  const rows = todos.map((t) => [String(t.id), t.done ? "[x]" : "[ ]", t.text]);
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) =>
    cells.map((c, i) => (i === cells.length - 1 ? c : c.padEnd(widths[i]))).join("  ");
  const sep = widths.map((w) => "-".repeat(w)).join("  ");
  return [line(headers), sep, ...rows.map(line)].join("\n");
}

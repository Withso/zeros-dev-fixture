import type { Todo } from "./store.ts";

const HEADERS = ["ID", "Done", "Task"];

export function formatTable(todos: Todo[]): string {
  if (todos.length === 0) return "No todos.";

  const rows = todos.map((t) => [String(t.id), t.done ? "[x]" : "[ ]", t.text]);
  const widths = HEADERS.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => r[i].length)),
  );
  const line = (cells: string[]) =>
    cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();

  return [
    line(HEADERS),
    line(widths.map((w) => "-".repeat(w))),
    ...rows.map(line),
  ].join("\n");
}

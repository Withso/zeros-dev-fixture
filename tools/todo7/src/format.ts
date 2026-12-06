import type { Todo } from "./store.ts";

export function formatTodoTable(todos: Todo[]): string {
  if (todos.length === 0) return "No todos.";
  const headers = ["ID", "Status", "Due", "Tags", "Task"];
  const rows = todos.map((todo) => [
    String(todo.id),
    todo.done ? "[x]" : "[ ]",
    todo.due ?? "-",
    todo.tags.length ? todo.tags.join(", ") : "-",
    todo.text,
  ]);
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => row[index].length)));
  const line = (cells: string[]) =>
    cells.map((cell, index) => (index === cells.length - 1 ? cell : cell.padEnd(widths[index]))).join("  ");
  const separator = widths.map((width) => "-".repeat(width)).join("  ");
  return [line(headers), separator, ...rows.map(line)].join("\n");
}

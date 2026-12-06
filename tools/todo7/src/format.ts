import type { Todo } from "./store.ts";

export function verboseDetails(todo: Todo): string {
  const tags = todo.tags.length ? todo.tags.join(", ") : "(none)";
  const due = todo.due ?? "(none)";
  const created = todo.createdAt || "(none)";
  return [`id: ${todo.id}`, `priority: ${todo.priority ?? "normal"}`, `tags: ${tags}`, `due: ${due}`, `created: ${created}`].join("\n");
}

export function formatTodoTable(todos: Todo[], options: { verbose?: boolean } = {}): string {
  if (todos.length === 0) return "No todos.";
  const verbose = Boolean(options.verbose);
  const headers = verbose
    ? ["ID", "Status", "Due", "Tags", "Priority", "Created", "Task"]
    : ["ID", "Status", "Due", "Tags", "Priority", "Task"];
  const rows = todos.map((todo) => {
    const cells = [
      String(todo.id),
      todo.done ? "[x]" : "[ ]",
      todo.due ?? "-",
      todo.tags.length ? todo.tags.join(", ") : "-",
      todo.priority ?? "normal",
    ];
    if (verbose) cells.push(todo.createdAt || "-");
    cells.push(todo.text);
    return cells;
  });
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => row[index].length)));
  const line = (cells: string[]) =>
    cells.map((cell, index) => (index === cells.length - 1 ? cell : cell.padEnd(widths[index]))).join("  ");
  const separator = widths.map((width) => "-".repeat(width)).join("  ");
  return [line(headers), separator, ...rows.map(line)].join("\n");
}

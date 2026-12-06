import { verboseDetails } from "../format.ts";
import { fail, ok, type RunOptions, type RunResult } from "../result.ts";
import { load, save, type Todo } from "../store.ts";
import { parseEditArgs } from "../validate.ts";

export function editCommand(args: string[], file: string, options: RunOptions = {}): RunResult {
  const input = parseEditArgs(args);
  const data = load(file);
  const index = data.todos.findIndex((todo) => todo.id === input.id);
  if (index === -1) return fail(`Error: no todo with id ${input.id}.`);
  const todo = data.todos[index];
  if (input.text !== undefined) todo.text = input.text;
  if (input.tags !== undefined) todo.tags = input.tags;
  if (input.due !== undefined) todo.due = input.due;
  if (input.priority !== undefined) todo.priority = input.priority;
  save(file, data);
  const summary = describeUpdate(todo);
  if (!options.verbose) return ok(summary);
  return ok(`${summary}\n${verboseDetails(todo)}\nstore: ${file}`);
}

function describeUpdate(todo: Todo): string {
  const tagPart = todo.tags.length ? ` [${todo.tags.join(", ")}]` : "";
  const duePart = todo.due ? ` due ${todo.due}` : "";
  const priorityPart = todo.priority === "normal" ? "" : ` priority ${todo.priority}`;
  return `Updated #${todo.id}: ${todo.text}${tagPart}${duePart}${priorityPart}`;
}

import { ok, type RunResult } from "../result.ts";
import { load, save, type Todo } from "../store.ts";
import { parseAddArgs } from "../validate.ts";

export function addCommand(args: string[], file: string): RunResult {
  const input = parseAddArgs(args);
  const data = load(file);
  if (!Number.isSafeInteger(data.nextId)) {
    throw new Error(`Cannot add a todo: the next id ${String(data.nextId)} is too large.`);
  }
  const todo: Todo = {
    id: data.nextId++,
    text: input.text,
    done: false,
    tags: input.tags,
    due: input.due,
    createdAt: new Date().toISOString(),
  };
  data.todos.push(todo);
  save(file, data);
  const tagPart = input.tags.length ? ` [${input.tags.join(", ")}]` : "";
  const duePart = input.due ? ` due ${input.due}` : "";
  return ok(`Added #${todo.id}: ${todo.text}${tagPart}${duePart}`);
}

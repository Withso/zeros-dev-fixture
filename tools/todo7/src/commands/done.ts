import { fail, ok, type RunResult } from "../result.ts";
import { load, save } from "../store.ts";
import { parseIdArgs } from "../validate.ts";

export function doneCommand(args: string[], file: string): RunResult {
  const id = parseIdArgs("done", args);
  const data = load(file);
  const index = data.todos.findIndex((todo) => todo.id === id);
  if (index === -1) return fail(`Error: no todo with id ${id}.`);
  data.todos[index].done = true;
  save(file, data);
  return ok(`Completed #${id}: ${data.todos[index].text}`);
}

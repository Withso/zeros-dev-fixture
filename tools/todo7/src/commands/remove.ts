import { verboseDetails } from "../format.ts";
import { fail, ok, type RunOptions, type RunResult } from "../result.ts";
import { load, save } from "../store.ts";
import { parseIdArgs } from "../validate.ts";

export function removeCommand(args: string[], file: string, options: RunOptions = {}): RunResult {
  const id = parseIdArgs("remove", args);
  const data = load(file);
  const index = data.todos.findIndex((todo) => todo.id === id);
  if (index === -1) return fail(`Error: no todo with id ${id}.`);
  const [removed] = data.todos.splice(index, 1);
  save(file, data);
  const summary = `Removed #${id}: ${removed.text}`;
  if (!options.verbose) return ok(summary);
  return ok(`${summary}\n${verboseDetails(removed)}\nstore: ${file}`);
}

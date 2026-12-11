import { ok, type RunOptions, type RunResult } from "../result.ts";
import { undoStore } from "../store.ts";
import { parseNoArgs } from "../validate.ts";

export function undoCommand(args: string[], file: string, options: RunOptions = {}): RunResult {
  parseNoArgs("undo", args);
  undoStore(file);
  const summary = "Undid the last change.";
  if (!options.verbose) return ok(summary);
  return ok(`${summary}\nstore: ${file}`);
}

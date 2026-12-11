import { formatTodoCsv } from "../csv.ts";
import { ok, type RunOptions, type RunResult } from "../result.ts";
import { load } from "../store.ts";
import { parseNoArgs } from "../validate.ts";

export function exportCommand(args: string[], file: string, options: RunOptions = {}): RunResult {
  parseNoArgs("export", args);
  const todos = load(file).todos;
  const csv = formatTodoCsv(todos);
  if (!options.verbose) return ok(csv);
  const noun = todos.length === 1 ? "todo" : "todos";
  return { code: 0, stdout: csv, stderr: `Exported ${todos.length} ${noun} from ${file}` };
}

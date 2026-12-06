import { formatTodoCsv } from "../csv.ts";
import { ok, type RunResult } from "../result.ts";
import { load } from "../store.ts";
import { parseNoArgs } from "../validate.ts";

export function exportCommand(args: string[], file: string): RunResult {
  parseNoArgs("export", args);
  return ok(formatTodoCsv(load(file).todos));
}

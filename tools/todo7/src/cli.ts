#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { parseFileOption, parseVerboseOption } from "./args.ts";
import { addCommand } from "./commands/add.ts";
import { clearDoneCommand } from "./commands/clear-done.ts";
import { doneCommand } from "./commands/done.ts";
import { editCommand } from "./commands/edit.ts";
import { exportCommand } from "./commands/export.ts";
import { USAGE, helpCommand } from "./commands/help.ts";
import { importCommand } from "./commands/import.ts";
import { listCommand } from "./commands/list.ts";
import { removeCommand } from "./commands/remove.ts";
import { searchCommand } from "./commands/search.ts";
import { statsCommand } from "./commands/stats.ts";
import { undoCommand } from "./commands/undo.ts";
import { UsageError } from "./errors.ts";
import { fail, type RunOptions, type RunResult } from "./result.ts";
import { resolveStorePath } from "./store.ts";

export { parseFileOption } from "./args.ts";
export { USAGE } from "./commands/help.ts";
export type { RunOptions, RunResult } from "./result.ts";

function execute(argv: string[], file: string, options: RunOptions): RunResult {
  const [cmd, ...args] = argv;
  switch (cmd) {
    case "add":
      return addCommand(args, file, options);
    case "list":
      return listCommand(args, file, options);
    case "search":
      return searchCommand(args, file, options);
    case "done":
      return doneCommand(args, file, options);
    case "remove":
      return removeCommand(args, file, options);
    case "edit":
      return editCommand(args, file, options);
    case "clear-done":
      return clearDoneCommand(args, file, options);
    case "undo":
      return undoCommand(args, file, options);
    case "import":
      return importCommand(args, file, options);
    case "export":
      return exportCommand(args, file, options);
    case "stats":
      return statsCommand(args, file, options);
    case undefined:
    case "help":
    case "-h":
    case "--help":
      return helpCommand(args);
    default:
      throw new UsageError(`unknown command "${cmd}".`);
  }
}

export function run(argv: string[], file: string, options: RunOptions = {}): RunResult {
  try {
    const parsed = parseVerboseOption(argv);
    return execute(parsed.rest, file, { ...options, verbose: Boolean(options.verbose) || parsed.verbose });
  } catch (err) {
    if (err instanceof UsageError) return fail(`Error: ${err.message}\n${USAGE}`, 2);
    return fail(`Error: ${(err as Error).message}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let result: RunResult;
  try {
    const { file, rest } = parseFileOption(process.argv.slice(2));
    result = run(rest, resolveStorePath({ file }));
  } catch (err) {
    const code = err instanceof UsageError ? 2 : 1;
    const message = err instanceof Error ? err.message : String(err);
    result = {
      code,
      stdout: "",
      stderr: code === 2 ? `Error: ${message}\n${USAGE}` : `Error: ${message}`,
    };
  }
  if (result.stdout) console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  process.exitCode = result.code;
}

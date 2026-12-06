#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { parseFileOption } from "./args.ts";
import { addCommand } from "./commands/add.ts";
import { doneCommand } from "./commands/done.ts";
import { exportCommand } from "./commands/export.ts";
import { USAGE, helpCommand } from "./commands/help.ts";
import { importCommand } from "./commands/import.ts";
import { listCommand } from "./commands/list.ts";
import { removeCommand } from "./commands/remove.ts";
import { statsCommand } from "./commands/stats.ts";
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
      return addCommand(args, file);
    case "list":
      return listCommand(args, file, options);
    case "done":
      return doneCommand(args, file);
    case "remove":
      return removeCommand(args, file);
    case "import":
      return importCommand(args, file);
    case "export":
      return exportCommand(args, file);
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
    return execute(argv, file, options);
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

#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { parseArgs } from "./args.ts";
import { addCommand } from "./commands/add.ts";
import { balanceCommand } from "./commands/balance.ts";
import { budgetCommand } from "./commands/budget.ts";
import { exportCommand } from "./commands/export.ts";
import { helpCommand } from "./commands/help.ts";
import { importCommand } from "./commands/import.ts";
import { recurringCommand } from "./commands/recurring.ts";
import { reportCommand } from "./commands/report.ts";
import { trialBalanceCommand } from "./commands/trial-balance.ts";
import { UsageError } from "./errors.ts";
import { resolveStorePath, type PathOptions } from "./store.ts";
import { USAGE } from "./usage.ts";

export { parseArgs } from "./args.ts";
export { USAGE };

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function run(argv: string[], options: PathOptions = {}): RunResult {
  try {
    const { file, rest } = parseArgs(argv);
    const path = resolveStorePath({ file, env: options.env ?? process.env, home: options.home });
    const [command, ...args] = rest;
    switch (command) {
      case "add":
        return { code: 0, stdout: addCommand(args, path), stderr: "" };
      case "balance":
        return { code: 0, stdout: balanceCommand(args, path), stderr: "" };
      case "trial-balance":
        return { code: 0, stdout: trialBalanceCommand(args, path), stderr: "" };
      case "report":
        return { code: 0, stdout: reportCommand(args, path), stderr: "" };
      case "export":
        return { code: 0, stdout: exportCommand(args, path), stderr: "" };
      case "import":
        return { code: 0, stdout: importCommand(args, path), stderr: "" };
      case "budget":
        return { code: 0, stdout: budgetCommand(args, path), stderr: "" };
      case "recurring":
        return { code: 0, stdout: recurringCommand(args, path), stderr: "" };
      case undefined:
      case "help":
      case "-h":
      case "--help":
        return { code: 0, stdout: helpCommand(args), stderr: "" };
      default:
        throw new UsageError(`Unknown command "${command}".`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { code: error instanceof UsageError ? 2 : 1, stdout: "", stderr: `Error: ${message}` };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const result = run(process.argv.slice(2));
  if (result.stdout) console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  process.exitCode = result.code;
}

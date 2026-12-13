#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { parseArgs } from "./args.ts";
import { ledgerCommands, type LedgerCommandName } from "./commands/index.ts";
import { helpCommand } from "./commands/help.ts";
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
    if (command === undefined || command === "help" || command === "-h" || command === "--help") {
      return { code: 0, stdout: helpCommand(args), stderr: "" };
    }
    if (Object.hasOwn(ledgerCommands, command)) {
      const handler = ledgerCommands[command as LedgerCommandName];
      const output = handler(args, path);
      if (typeof output === "string") return { code: 0, stdout: output, stderr: "" };
      return { code: output.code, stdout: output.stdout, stderr: "" };
    }
    throw new UsageError(`Unknown command "${command}".`);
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

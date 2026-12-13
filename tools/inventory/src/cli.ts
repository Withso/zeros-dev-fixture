import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { add } from "./commands/add.ts";
import { adjust } from "./commands/adjust.ts";
import { remove } from "./commands/remove.ts";
import { list } from "./commands/list.ts";
import { search } from "./commands/search.ts";
import { lowStock } from "./commands/low-stock.ts";
import { summary } from "./commands/summary.ts";
import { validate } from "./commands/validate.ts";
import { help } from "./commands/help.ts";
import { importCsv } from "./commands/import.ts";
import { exportCsv } from "./commands/export.ts";
import { filePath, UsageError } from "./validation.ts";

export interface Result { code: number; stdout: string; stderr: string }
export interface Options { env?: NodeJS.ProcessEnv; home?: string }

type Command = (args: string[], path: string, literalFrom?: number) => string;
const commands = new Map<string, Command>([
  ["add", add], ["remove", remove], ["list", list], ["search", search],
  ["low-stock", lowStock], ["help", help], ["-h", help], ["--help", help],
  ["import", importCsv], ["export", exportCsv],
  ["summary", summary],
  ["validate", validate],
  ["adjust", adjust],
]);

export function run(argv: string[], { env = process.env, home = homedir() }: Options = {}): Result {
  try {
    let file: string | undefined;
    let literalFrom: number | undefined;
    const rest: string[] = [];
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i];
      if (arg === "--") {
        literalFrom = rest.length;
        rest.push(...argv.slice(i + 1));
        break;
      }
      if (arg === "--file" || arg.startsWith("--file=")) {
        const value = arg === "--file" ? argv[++i] : arg.slice(7);
        if (!value || (arg === "--file" && value.startsWith("--"))) throw new UsageError("--file requires a path.");
        file = filePath(value, "--file path");
      } else rest.push(arg);
    }
    const path = resolve(file ?? (env.INVENTORY_FILE ? filePath(env.INVENTORY_FILE, "INVENTORY_FILE") : join(home, ".inventory.json")));
    const [command = "help", ...args] = rest;
    const handler = commands.get(command);
    if (!handler) throw new UsageError(`Unknown command "${command}". Run help for usage.`);
    const literalArgument = literalFrom === undefined ? undefined : Math.max(0, literalFrom - 1);
    return { code: 0, stdout: handler(args, path, literalArgument), stderr: "" };
  } catch (error) {
    return { code: error instanceof UsageError ? 2 : 1, stdout: "", stderr: `Error: ${(error as Error).message}` };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const result = run(process.argv.slice(2));
  if (result.stdout) console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  process.exitCode = result.code;
}

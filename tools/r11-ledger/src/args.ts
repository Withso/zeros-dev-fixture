import { UsageError } from "./errors.ts";
import { parseStorePath } from "./validate/paths.ts";

export interface ParsedArgs {
  file?: string;
  rest: string[];
}

export function parseArgs(argv: string[]): ParsedArgs {
  const rest: string[] = [];
  let file: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      rest.push(...argv.slice(i + 1));
      break;
    }
    if (arg === "--file" || arg.startsWith("--file=")) {
      const value = arg === "--file" ? argv[++i] : arg.slice("--file=".length);
      if (value === undefined || value === "") throw new UsageError("--file requires a path.");
      file = parseStorePath(value, "--file");
    } else {
      rest.push(arg);
    }
  }
  return { file, rest };
}

export function splitFlag(arg: string): { flag: string; inline?: string } {
  const eq = arg.indexOf("=");
  if (eq === -1) return { flag: arg };
  return { flag: arg.slice(0, eq), inline: arg.slice(eq + 1) };
}

export function optionValue(
  args: string[],
  index: number,
  flag: string,
  message: string,
): { value: string; next: number } {
  const arg = args[index];
  if (arg.startsWith(`${flag}=`)) {
    const value = arg.slice(flag.length + 1);
    if (value === "") throw new UsageError(message);
    return { value, next: index };
  }
  const value = args[index + 1];
  if (value === undefined || value === "" || value.startsWith("--")) throw new UsageError(message);
  return { value, next: index + 1 };
}

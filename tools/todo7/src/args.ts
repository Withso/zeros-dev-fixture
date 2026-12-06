import { UsageError } from "./errors.ts";

export interface ParsedArgs {
  file?: string;
  rest: string[];
}

export type FlagKind = "boolean" | "string";

export interface FlagDef {
  kind: FlagKind;
  repeat?: boolean;
}

// Pulls `--file <path>` / `--file=<path>` out of argv (any position, before a `--`).
export function parseFileOption(argv: string[]): ParsedArgs {
  const rest: string[] = [];
  let file: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      rest.push(...argv.slice(i + 1));
      break;
    }
    if (arg === "--file") {
      const value = argv[i + 1];
      if (value === undefined || value === "" || value.startsWith("--")) {
        throw new UsageError("--file requires a path.");
      }
      file = value;
      i++;
    } else if (arg.startsWith("--file=")) {
      const value = arg.slice("--file=".length);
      if (value === "") throw new UsageError("--file requires a path.");
      file = value;
    } else {
      rest.push(arg);
    }
  }
  return { file, rest };
}

// Pulls `--verbose` out of argv (any position, before a `--`).
export function parseVerboseOption(argv: string[]): { verbose: boolean; rest: string[] } {
  const rest: string[] = [];
  let verbose = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      rest.push(...argv.slice(i));
      break;
    }
    if (arg === "--verbose") {
      if (verbose) throw new UsageError("--verbose was given more than once.");
      verbose = true;
      continue;
    }
    if (arg.startsWith("--verbose=")) throw new UsageError("--verbose does not take a value.");
    rest.push(arg);
  }
  return { verbose, rest };
}

export function parseCommandArgs(
  argv: string[],
  flags: Record<string, FlagDef>,
): { positionals: string[]; values: Record<string, string[]> } {
  const positionals: string[] = [];
  const values: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    // Negative numbers are ids, not options (`done -1`).
    if (!arg.startsWith("-") || /^-\d+$/.test(arg)) {
      positionals.push(arg);
      continue;
    }
    let name = arg;
    let inline: string | undefined;
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      name = arg.slice(0, eq);
      inline = arg.slice(eq + 1);
    }
    const def = flags[name];
    if (!def) throw new UsageError(`unknown option "${name}".`);
    const already = values[name] ?? [];
    if (already.length > 0 && !def.repeat) throw new UsageError(`${name} was given more than once.`);
    if (def.kind === "boolean") {
      if (inline !== undefined) throw new UsageError(`${name} does not take a value.`);
      values[name] = [...already, "true"];
      continue;
    }
    let value: string;
    if (inline !== undefined) {
      value = inline;
    } else {
      const next = argv[i + 1];
      if (next === undefined) throw new UsageError(`${name} requires a value.`);
      value = next;
      i++;
    }
    if (value === "" || value.startsWith("--")) throw new UsageError(`${name} requires a value.`);
    values[name] = [...already, value];
  }
  return { positionals, values };
}

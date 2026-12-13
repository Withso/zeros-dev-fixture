#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { formatTable } from "./table.ts";
import { load, resolveStorePath, save } from "./store.ts";

const USAGE = `Usage: todo [--file <path>] <command> [args]

Commands:
  add <text...>   Add a new todo (text must not be blank)
  list [--all|--pending|--done]
                  List todos (default: all; alias: ls)
  done <id>       Mark a todo as done
  remove <id>     Remove a todo (alias: rm)
  clear          Remove completed todos only
  help           Show this help (also: -h, --help)

Options:
  --file <path>   Use this data file (also: --file=<path>)
                  Overrides $TODO_FILE; default: ~/.todo.json
  --             Stop parsing --file; pass remaining arguments through

--file may appear before or after the command, before --.
Example: todo add -- remember the --file flag`;

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export class UsageError extends Error {}

export interface ParsedArgs {
  file?: string;
  rest: string[];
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
      const value = argv[++i];
      if (value === undefined || value === "") throw new UsageError("--file requires a path.");
      file = value;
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

function parseId(arg: string | undefined): number | null {
  if (arg === undefined || !/^\d+$/.test(arg)) return null;
  return Number(arg);
}

export function run(argv: string[], file: string): RunResult {
  const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "" });
  const fail = (stderr: string, code = 1): RunResult => ({ code, stdout: "", stderr });

  const [cmd, ...args] = argv;
  switch (cmd) {
    case "add": {
      const text = args.join(" ").trim();
      if (!text) return fail("Error: add requires some text; task text cannot be blank or whitespace-only.\n" + USAGE, 2);
      const data = load(file);
      const todo = { id: data.nextId++, text, done: false, createdAt: new Date().toISOString() };
      data.todos.push(todo);
      save(file, data);
      return ok(`Added #${todo.id}: ${todo.text}`);
    }
    case "list":
    case "ls": {
      const filter = args[0] ?? "--all";
      const data = load(file);
      let todos = data.todos;
      if (filter === "--pending") todos = todos.filter((t) => !t.done);
      else if (filter === "--done") todos = todos.filter((t) => t.done);
      else if (filter !== "--all") return fail(`Error: unknown list option "${filter}".`, 2);
      return ok(formatTable(todos));
    }
    case "clear": {
      if (args.length) return fail("Error: clear takes no arguments.", 2);
      const data = load(file);
      const previousCount = data.todos.length;
      data.todos = data.todos.filter((t) => !t.done);
      const removed = previousCount - data.todos.length;
      save(file, data);
      return ok(`Cleared ${removed} completed todos.`);
    }
    case "done":
    case "remove":
    case "rm": {
      const id = parseId(args[0]);
      if (id === null) return fail(`Error: ${cmd} requires a numeric id.`, 2);
      const data = load(file);
      const idx = data.todos.findIndex((t) => t.id === id);
      if (idx === -1) return fail(`Error: no todo with id ${id}.`);
      if (cmd === "done") {
        data.todos[idx].done = true;
        save(file, data);
        return ok(`Completed #${id}: ${data.todos[idx].text}`);
      }
      const [removed] = data.todos.splice(idx, 1);
      save(file, data);
      return ok(`Removed #${id}: ${removed.text}`);
    }
    case undefined:
    case "help":
    case "-h":
    case "--help":
      return ok(USAGE);
    default:
      return fail(`Error: unknown command "${cmd}".\n` + USAGE, 2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let result: RunResult;
  try {
    const { file, rest } = parseFileOption(process.argv.slice(2));
    result = run(rest, resolveStorePath({ file }));
  } catch (err) {
    const code = err instanceof UsageError ? 2 : 1;
    result = { code, stdout: "", stderr: `Error: ${(err as Error).message}` };
  }
  if (result.stdout) console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  process.exitCode = result.code;
}

import { formatTable } from "./format.ts";
import { loadTodos, nextId, resolveStorePath, saveTodos } from "./store.ts";

const USAGE = `Usage: todo [--file <path>] <command> [args]

Commands:
  add <text...>   Add a todo
  list            List all todos
  done <id>       Mark a todo as done
  remove <id>     Delete a todo

Options:
  --file <path>   Store file (default: $TODO_FILE or ~/.todo.json)`;

export interface RunOptions {
  env?: NodeJS.ProcessEnv;
  out?: (line: string) => void;
  err?: (line: string) => void;
}

export async function run(argv: string[], opts: RunOptions): Promise<number> {
  const out = opts.out ?? console.log;
  const err = opts.err ?? console.error;
  let file: string | undefined;
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--file" || arg.startsWith("--file=")) {
      file = arg === "--file" ? argv[++i] : arg.slice("--file=".length);
      if (!file) {
        err("--file: missing path");
        return 1;
      }
    } else {
      rest.push(arg);
    }
  }
  const storePath = resolveStorePath({ file, env: opts.env });
  const [command, ...args] = rest;

  switch (command) {
    case "add": {
      const text = args.join(" ").trim();
      if (!text) {
        err("add: missing todo text");
        return 1;
      }
      const todos = await loadTodos(storePath);
      const todo = { id: nextId(todos), text, done: false, createdAt: new Date().toISOString() };
      todos.push(todo);
      await saveTodos(storePath, todos);
      out(`Added #${todo.id}: ${text}`);
      return 0;
    }
    case "list": {
      out(formatTable(await loadTodos(storePath)));
      return 0;
    }
    case "done":
    case "remove": {
      const id = Number(args[0]);
      if (!Number.isInteger(id) || id <= 0) {
        err(`${command}: expected a numeric id`);
        return 1;
      }
      const todos = await loadTodos(storePath);
      const index = todos.findIndex((t) => t.id === id);
      if (index === -1) {
        err(`${command}: no todo with id ${id}`);
        return 1;
      }
      if (command === "done") {
        todos[index].done = true;
        out(`Completed #${id}: ${todos[index].text}`);
      } else {
        const [removed] = todos.splice(index, 1);
        out(`Removed #${id}: ${removed.text}`);
      }
      await saveTodos(storePath, todos);
      return 0;
    }
    case undefined:
    case "help": {
      out(USAGE);
      return 0;
    }
    default: {
      err(`Unknown command: ${command}\n\n${USAGE}`);
      return 1;
    }
  }
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {});
}

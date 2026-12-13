import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export interface Todo {
  id: number;
  text: string;
  done: boolean;
  createdAt: string;
}

export interface TodoData {
  nextId: number;
  todos: Todo[];
}

export interface PathOptions {
  file?: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
}

// Precedence: explicit --file, then $TODO_FILE, then ~/.todo.json.
export function resolveStorePath({ file, env = process.env, home = homedir() }: PathOptions = {}): string {
  if (file) return resolve(file);
  if (env.TODO_FILE) return resolve(env.TODO_FILE);
  return join(home, ".todo.json");
}

export function emptyData(): TodoData {
  return { nextId: 1, todos: [] };
}

export function load(path: string): TodoData {
  if (!existsSync(path)) return emptyData();
  const raw = readFileSync(path, "utf8");
  if (raw.trim() === "") return emptyData();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Could not parse ${path}: ${(err as Error).message}`);
  }
  const data = parsed as Partial<TodoData>;
  if (!data || !Array.isArray(data.todos)) {
    throw new Error(`Invalid todo file ${path}: missing "todos" array`);
  }
  const maxId = data.todos.reduce((m, t) => Math.max(m, t.id), 0);
  return {
    nextId: Math.max(typeof data.nextId === "number" ? data.nextId : 1, maxId + 1),
    todos: data.todos,
  };
}

export function save(path: string, data: TodoData): void {
  mkdirSync(dirname(path), { recursive: true });
  // Write to a temp file and rename so a crash never leaves a half-written file.
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
  renameSync(tmp, path);
}

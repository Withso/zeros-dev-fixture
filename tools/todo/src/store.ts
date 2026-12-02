import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Todo {
  id: number;
  text: string;
  done: boolean;
  createdAt: string;
}

export interface StorePathOptions {
  file?: string;
  env?: NodeJS.ProcessEnv;
}

// Precedence: --file, then TODO_FILE, then ~/.todo.json.
export function resolveStorePath({ file, env = process.env }: StorePathOptions = {}): string {
  return file || env.TODO_FILE || join(homedir(), ".todo.json");
}

export async function loadTodos(path: string): Promise<Todo[]> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data)) {
    throw new Error(`${path}: expected a JSON array of todos`);
  }
  return data as Todo[];
}

// Write to a temp file and rename so a crash mid-write can't truncate the store.
export async function saveTodos(path: string, todos: Todo[]): Promise<void> {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(todos, null, 2) + "\n", "utf8");
  await rename(tmp, path);
}

export function nextId(todos: Todo[]): number {
  return todos.reduce((max, t) => Math.max(max, t.id), 0) + 1;
}

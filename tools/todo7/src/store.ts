import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { isValidDate } from "./dates.ts";
import { MAX_TAG_LENGTH } from "./limits.ts";

const TAG_RE = new RegExp(`^[A-Za-z0-9][A-Za-z0-9_-]{0,${MAX_TAG_LENGTH - 1}}$`);

export const PRIORITIES = ["low", "normal", "high"] as const;
export type Priority = (typeof PRIORITIES)[number];

export function isPriority(value: string): value is Priority {
  return (PRIORITIES as readonly string[]).includes(value);
}

export interface Todo {
  id: number;
  text: string;
  done: boolean;
  tags: string[];
  due: string | null;
  priority: Priority;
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

export function isValidTag(tag: string): boolean {
  return TAG_RE.test(tag);
}

// Precedence: explicit --file, then $TODO7_FILE, then ~/.todo7.json.
export function resolveStorePath({ file, env = process.env, home = homedir() }: PathOptions = {}): string {
  if (file) return resolve(file);
  if (env.TODO7_FILE) return resolve(env.TODO7_FILE);
  return join(home, ".todo7.json");
}

export function emptyData(): TodoData {
  return { nextId: 1, todos: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(path: string, detail: string): Error {
  return new Error(`Invalid todo file ${path}: ${detail}`);
}

function assertTodoFile(path: string): void {
  if (existsSync(path) && statSync(path).isDirectory()) {
    throw new Error(`Cannot use ${path}: the path is a directory, not a todo file.`);
  }
}

function parseTodo(value: unknown, path: string, index: number): Todo {
  if (!isRecord(value)) throw invalid(path, `todo at index ${index} is not an object`);
  const { id, text, done, tags, due, priority, createdAt } = value;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
    throw invalid(path, `todo at index ${index} has an invalid id`);
  }
  if (typeof text !== "string") throw invalid(path, `todo at index ${index} has invalid text`);
  if (typeof done !== "boolean") throw invalid(path, `todo at index ${index} has an invalid done flag`);

  let parsedTags: string[] = [];
  if (tags !== undefined) {
    if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== "string" || !isValidTag(tag))) {
      throw invalid(path, `todo at index ${index} has invalid tags`);
    }
    parsedTags = tags;
  }

  let parsedDue: string | null = null;
  if (due !== undefined && due !== null) {
    if (typeof due !== "string" || !isValidDate(due)) {
      throw invalid(path, `todo at index ${index} has an invalid due date`);
    }
    parsedDue = due;
  }

  // Older stores omit priority. Treat that as normal and persist it on the next save.
  let parsedPriority: Priority = "normal";
  if (priority !== undefined) {
    if (typeof priority !== "string" || !isPriority(priority)) {
      throw invalid(path, `todo at index ${index} has an invalid priority`);
    }
    parsedPriority = priority;
  }

  if (createdAt !== undefined && typeof createdAt !== "string") {
    throw invalid(path, `todo at index ${index} has an invalid createdAt`);
  }

  return {
    id,
    text,
    done,
    tags: parsedTags,
    due: parsedDue,
    priority: parsedPriority,
    createdAt: typeof createdAt === "string" ? createdAt : "",
  };
}

export function load(path: string): TodoData {
  if (!existsSync(path)) return emptyData();
  assertTodoFile(path);
  const raw = readFileSync(path, "utf8");
  if (raw.trim() === "") return emptyData();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Could not parse ${path}: ${(err as Error).message}`);
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.todos)) {
    throw invalid(path, 'missing "todos" array');
  }
  const todos = parsed.todos.map((todo, index) => parseTodo(todo, path, index));
  const seen = new Set<number>();
  for (const todo of todos) {
    if (seen.has(todo.id)) throw invalid(path, `duplicate id ${todo.id}`);
    seen.add(todo.id);
  }
  const maxId = todos.reduce((max, todo) => Math.max(max, todo.id), 0);
  const storedNext =
    typeof parsed.nextId === "number" && Number.isSafeInteger(parsed.nextId) && parsed.nextId > 0
      ? parsed.nextId
      : 1;
  return { nextId: Math.max(storedNext, maxId + 1), todos };
}

const MISSING_BACKUP = Buffer.from("# todo7-undo-missing\n");

export function backupPath(path: string): string {
  return `${path}.bak`;
}

export function save(path: string, data: TodoData): void {
  assertTodoFile(path);
  mkdirSync(dirname(path), { recursive: true });
  // Write to a temp file and rename so a crash never leaves a half-written file.
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
  rememberPrevious(path);
  renameSync(tmp, path);
}

// Keep one previous snapshot in `<store>.bak`. A missing store is recorded with a marker.
function rememberPrevious(path: string): void {
  const bakTmp = `${backupPath(path)}.${process.pid}.tmp`;
  if (existsSync(path)) copyFileSync(path, bakTmp);
  else writeFileSync(bakTmp, MISSING_BACKUP);
  renameSync(bakTmp, backupPath(path));
}

export function undoStore(path: string): void {
  const bak = backupPath(path);
  if (!existsSync(bak)) throw new Error("Nothing to undo.");
  if (statSync(bak).isDirectory()) throw new Error(`Cannot use ${bak}: the path is a directory, not a backup.`);
  const previous = readFileSync(bak);
  if (previous.equals(MISSING_BACKUP)) {
    if (existsSync(path) && statSync(path).isDirectory()) {
      throw new Error(`Cannot use ${path}: the path is a directory, not a todo file.`);
    }
    if (existsSync(path)) unlinkSync(path);
  } else {
    assertTodoFile(path);
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, previous);
    renameSync(tmp, path);
  }
  unlinkSync(bak);
}

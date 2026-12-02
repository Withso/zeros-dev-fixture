import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";
import { loadTodos } from "../src/store.ts";

let dir: string;
let storePath: string;
let out: string[];
let err: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "todo-cli-"));
  storePath = join(dir, "todos.json");
  out = [];
  err = [];
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const todo = (...argv: string[]) =>
  run(argv, { env: { TODO_FILE: storePath }, out: (l) => out.push(l), err: (l) => err.push(l) });

test("add stores a todo and joins multi-word text", async () => {
  assert.equal(await todo("add", "buy", "milk"), 0);
  assert.deepEqual(out, ["Added #1: buy milk"]);
  const [saved] = await loadTodos(storePath);
  assert.equal(saved.text, "buy milk");
  assert.equal(saved.done, false);
});

test("add without text fails", async () => {
  assert.equal(await todo("add"), 1);
  assert.match(err[0], /missing todo text/);
});

test("list prints a table", async () => {
  await todo("add", "one");
  await todo("add", "two");
  out = [];
  assert.equal(await todo("list"), 0);
  assert.match(out[0], /1\s+\[ \]\s+one\n2\s+\[ \]\s+two$/);
});

test("done marks a todo complete", async () => {
  await todo("add", "one");
  assert.equal(await todo("done", "1"), 0);
  assert.equal((await loadTodos(storePath))[0].done, true);
});

test("remove deletes a todo and ids are not reused", async () => {
  await todo("add", "one");
  await todo("add", "two");
  assert.equal(await todo("remove", "1"), 0);
  await todo("add", "three");
  assert.deepEqual(
    (await loadTodos(storePath)).map((t) => t.id),
    [2, 3],
  );
});

test("done/remove reject bad or unknown ids", async () => {
  assert.equal(await todo("done", "abc"), 1);
  assert.equal(await todo("remove", "99"), 1);
  assert.match(err[0], /expected a numeric id/);
  assert.match(err[1], /no todo with id 99/);
});

test("unknown command prints usage and fails", async () => {
  assert.equal(await todo("frobnicate"), 1);
  assert.match(err[0], /Unknown command: frobnicate[\s\S]*Usage:/);
});

test("runs as a script using TODO_FILE", async () => {
  const cli = join(import.meta.dirname, "../src/cli.ts");
  const env = { ...process.env, TODO_FILE: storePath };
  const exec = promisify(execFile);
  await exec(process.execPath, [cli, "add", "from", "shell"], { env });
  const { stdout } = await exec(process.execPath, [cli, "list"], { env });
  assert.match(stdout, /from shell/);
});

test("--file overrides TODO_FILE in either position", async () => {
  const other = join(dir, "other.json");
  assert.equal(await todo("--file", other, "add", "elsewhere"), 0);
  assert.equal(await todo("list", `--file=${other}`), 0);
  assert.match(out.at(-1)!, /elsewhere/);
  assert.deepEqual(await loadTodos(storePath), []);
  assert.equal((await loadTodos(other)).length, 1);
});

test("--file without a path fails", async () => {
  assert.equal(await todo("list", "--file"), 1);
  assert.match(err[0], /--file: missing path/);
});

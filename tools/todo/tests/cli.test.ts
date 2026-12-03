import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { tempFile } from "./helpers.ts";

test("add creates todos with incrementing ids", () => {
  const file = tempFile();
  assert.equal(run(["add", "Buy", "milk"], file).stdout, "Added #1: Buy milk");
  assert.equal(run(["add", "Walk dog"], file).stdout, "Added #2: Walk dog");
  assert.deepEqual(load(file).todos.map((t) => [t.id, t.text, t.done]), [
    [1, "Buy milk", false],
    [2, "Walk dog", false],
  ]);
});

test("add without text is a usage error", () => {
  const res = run(["add"], tempFile());
  assert.equal(res.code, 2);
  assert.match(res.stderr, /requires some text/);
});

test("list shows a table and supports filters", () => {
  const file = tempFile();
  run(["add", "one"], file);
  run(["add", "two"], file);
  run(["done", "1"], file);
  assert.match(run(["list"], file).stdout, /1\s+\[x\]\s+one\n2\s+\[ \]\s+two/);
  assert.doesNotMatch(run(["list", "--pending"], file).stdout, /\bone\b/);
  assert.doesNotMatch(run(["list", "--done"], file).stdout, /\btwo\b/);
  assert.equal(run(["list", "--bogus"], file).code, 2);
});

test("list on an empty store", () => {
  assert.equal(run(["list"], tempFile()).stdout, "No todos.");
});

test("done marks a todo complete", () => {
  const file = tempFile();
  run(["add", "task"], file);
  const res = run(["done", "1"], file);
  assert.equal(res.code, 0);
  assert.equal(load(file).todos[0].done, true);
});

test("remove deletes a todo and ids are not reused", () => {
  const file = tempFile();
  run(["add", "a"], file);
  run(["add", "b"], file);
  assert.equal(run(["remove", "2"], file).stdout, "Removed #2: b");
  run(["add", "c"], file);
  assert.deepEqual(load(file).todos.map((t) => t.id), [1, 3]);
});

test("done/remove validate ids", () => {
  const file = tempFile();
  assert.equal(run(["done"], file).code, 2);
  assert.equal(run(["remove", "abc"], file).code, 2);
  const missing = run(["done", "42"], file);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /no todo with id 42/);
});

test("unknown command is a usage error", () => {
  const res = run(["frobnicate"], tempFile());
  assert.equal(res.code, 2);
  assert.match(res.stderr, /unknown command/);
});

test("executable entrypoint works end to end", () => {
  const file = tempFile();
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const env = { ...process.env, TODO_FILE: file };
  const add = spawnSync(process.execPath, [cli, "add", "from", "subprocess"], { env, encoding: "utf8" });
  assert.equal(add.status, 0, add.stderr);
  assert.equal(add.stdout.trim(), "Added #1: from subprocess");
  const bad = spawnSync(process.execPath, [cli, "done", "9"], { env, encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /no todo with id 9/);
});

test("--file option overrides TODO_FILE in the executable", () => {
  const envFile = tempFile();
  const optFile = tempFile();
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const env = { ...process.env, TODO_FILE: envFile };
  const exec = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { env, encoding: "utf8" });

  assert.equal(exec("--file", optFile, "add", "first").status, 0);
  assert.equal(exec("add", "second", `--file=${optFile}`).status, 0);
  assert.deepEqual(load(optFile).todos.map((t) => t.text), ["first", "second"]);
  assert.deepEqual(load(envFile).todos, []);

  const missing = exec("list", "--file");
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--file requires a path/);
});

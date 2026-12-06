import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { USAGE, parseFileOption, run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { tempFile } from "./helpers.ts";

test("add creates todos with incrementing ids, tags, and due dates", () => {
  const file = tempFile();
  assert.equal(
    run(["add", "Ship", "report", "--tag", "work", "--due", "2026-12-15"], file).stdout,
    "Added #1: Ship report [work] due 2026-12-15",
  );
  assert.equal(run(["add", "Buy milk", "--tag", "home,errand"], file).stdout, "Added #2: Buy milk [home, errand]");
  assert.equal(run(["add", "--tag=Work", "Plan", "--tag", "work"], file).stdout, "Added #3: Plan [Work]");

  const todos = load(file).todos.map(({ createdAt, ...todo }) => todo);
  assert.deepEqual(todos, [
    { id: 1, text: "Ship report", done: false, tags: ["work"], due: "2026-12-15", priority: "normal" },
    { id: 2, text: "Buy milk", done: false, tags: ["home", "errand"], due: null, priority: "normal" },
    { id: 3, text: "Plan", done: false, tags: ["Work"], due: null, priority: "normal" },
  ]);
  assert.match(load(file).todos[0].createdAt, /^\d{4}-\d{2}-\d{2}T/);
});

test("add without text is a usage error and does not create a file", () => {
  const file = tempFile();
  for (const args of [["add"], ["add", ""], ["add", "   "], ["add", " ", "\t"]]) {
    const res = run(args, file);
    assert.equal(res.code, 2);
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /task text cannot be blank or whitespace-only/);
    assert.equal(existsSync(file), false);
  }
});

test("add rejects blank text, bad tags, bad dates, and control characters without changing the store", () => {
  const file = tempFile();
  run(["add", "existing task"], file);
  const before = load(file);

  const cases = [
    ["add", "   "],
    ["add", "ok", "--due", "2026-02-31"],
    ["add", "ok", "--due", "15-12-2026"],
    ["add", "ok", "--due"],
    ["add", "ok", "--due", "2026-12-01", "--due", "2026-12-02"],
    ["add", "ok", "--tag", "has space"],
    ["add", "ok", "--tag", "-nope"],
    ["add", "bad\ntext"],
  ];
  for (const args of cases) {
    const res = run(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.deepEqual(load(file), before);
  }
});

test("add keeps literal text after --", () => {
  const file = tempFile();
  assert.equal(run(["add", "--", "--tag", "literal"], file).stdout, "Added #1: --tag literal");
  assert.deepEqual(load(file).todos[0].tags, []);
  assert.equal(load(file).todos[0].due, null);
});

test("list shows due dates and tags and does not create a missing file", () => {
  const missing = tempFile();
  assert.deepEqual(run(["list"], missing), { code: 0, stdout: "No todos.", stderr: "" });
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  run(["add", "Ship report", "--tag", "work", "--due", "2026-12-15"], file);
  run(["add", "Buy milk", "--tag", "home"], file);
  run(["done", "2"], file);
  const listed = run(["list"], file);
  assert.equal(listed.code, 0);
  assert.match(listed.stdout, /1\s+\[ \]\s+2026-12-15\s+work\s+normal\s+Ship report/);
  assert.match(listed.stdout, /2\s+\[x\]\s+-\s+home\s+normal\s+Buy milk/);
  assert.match(run(["list", "--pending"], file).stdout, /Ship report/);
  assert.doesNotMatch(run(["list", "--pending"], file).stdout, /Buy milk/);
  assert.match(run(["list", "--done"], file).stdout, /Buy milk/);
  assert.doesNotMatch(run(["list", "--done"], file).stdout, /Ship report/);
});

test("list filters by tag case-insensitively and requires every tag", () => {
  const file = tempFile();
  run(["add", "report", "--tag", "Work", "--tag", "urgent"], file);
  run(["add", "milk", "--tag", "home"], file);
  run(["add", "notes", "--tag", "work"], file);

  const work = run(["list", "--tag", "work"], file);
  assert.match(work.stdout, /report/);
  assert.match(work.stdout, /notes/);
  assert.doesNotMatch(work.stdout, /milk/);

  const both = run(["list", "--tag", "work,urgent"], file);
  assert.match(both.stdout, /report/);
  assert.doesNotMatch(both.stdout, /notes/);
  assert.doesNotMatch(both.stdout, /milk/);

  assert.equal(run(["list", "--tag", "missing"], file).stdout, "No todos.");
  assert.equal(run(["list", "--tag", "work", "--pending"], file).code, 0);
  assert.equal(run(["list", "work"], file).code, 2);
  assert.equal(run(["list", "--pending", "--done"], file).code, 2);
  assert.equal(run(["list", "--bogus"], file).code, 2);
});

test("list filters by due date and overdue uses the injected today", () => {
  const file = tempFile();
  run(["add", "past", "--due", "2026-12-05", "--tag", "work"], file);
  run(["add", "today", "--due", "2026-12-06"], file);
  run(["add", "future", "--due", "2026-12-07", "--tag", "work"], file);
  run(["add", "undated", "--tag", "work"], file);
  run(["add", "past done", "--due", "2026-12-01"], file);
  run(["done", "5"], file);
  const today = "2026-12-06";

  const overdue = run(["list", "--overdue"], file, { today });
  assert.match(overdue.stdout, /\bpast\b/);
  assert.doesNotMatch(overdue.stdout, /today/);
  assert.doesNotMatch(overdue.stdout, /future/);
  assert.doesNotMatch(overdue.stdout, /undated/);
  assert.doesNotMatch(overdue.stdout, /past done/);

  const before = run(["list", "--due-before", "2026-12-06"], file);
  assert.match(before.stdout, /\bpast\b/);
  assert.match(before.stdout, /past done/);
  assert.doesNotMatch(before.stdout, /\btoday\b/);
  assert.doesNotMatch(before.stdout, /undated/);

  const on = run(["list", "--due-on", "2026-12-06"], file);
  assert.match(on.stdout, /\btoday\b/);
  assert.doesNotMatch(on.stdout, /\bpast\b/);

  const after = run(["list", "--due-after=2026-12-06"], file);
  assert.match(after.stdout, /future/);
  assert.doesNotMatch(after.stdout, /\btoday\b/);

  const combined = run(["list", "--tag", "work", "--due-after", "2026-12-05"], file);
  assert.match(combined.stdout, /future/);
  assert.doesNotMatch(combined.stdout, /\bpast\b/);
  assert.doesNotMatch(combined.stdout, /undated/);

  assert.equal(run(["list", "--due-on", "2026-02-31"], file).code, 2);
  assert.equal(run(["list", "--done", "--overdue"], file, { today }).stdout, "No todos.");
});

test("overdue without an injected today uses a real calendar boundary", () => {
  const file = tempFile();
  run(["add", "ancient", "--due", "1999-01-01"], file);
  run(["add", "distant", "--due", "2999-01-01"], file);
  const out = run(["list", "--overdue"], file).stdout;
  assert.match(out, /ancient/);
  assert.doesNotMatch(out, /distant/);
});

test("done marks a todo complete without changing its tags or due date", () => {
  const file = tempFile();
  run(["add", "task", "--tag", "work", "--due", "2026-12-20"], file);
  const before = load(file).todos[0];
  const res = run(["done", "1"], file);
  assert.deepEqual(res, { code: 0, stdout: "Completed #1: task", stderr: "" });
  const after = load(file).todos[0];
  assert.equal(after.done, true);
  assert.equal(after.text, before.text);
  assert.deepEqual(after.tags, before.tags);
  assert.equal(after.due, before.due);
  assert.equal(after.createdAt, before.createdAt);
  assert.equal(after.id, before.id);
});

test("remove deletes a todo and ids are not reused", () => {
  const file = tempFile();
  run(["add", "a"], file);
  run(["add", "b", "--tag", "keep"], file);
  run(["add", "c"], file);
  const before = load(file);
  assert.equal(run(["remove", "2"], file).stdout, "Removed #2: b");
  assert.deepEqual(load(file).todos, [before.todos[0], before.todos[2]]);
  run(["add", "d"], file);
  assert.deepEqual(
    load(file).todos.map((todo) => todo.id),
    [1, 3, 4],
  );
});

test("done and remove validate ids and leave the store unchanged on failure", () => {
  const file = tempFile();
  run(["add", "keep this task"], file);
  const before = load(file);
  assert.equal(run(["done"], file).code, 2);
  assert.equal(run(["remove", "abc"], file).code, 2);
  assert.equal(run(["remove", "0"], file).code, 2);
  assert.equal(run(["remove", "1", "2"], file).code, 2);
  assert.deepEqual(run(["remove", "42"], file), {
    code: 1,
    stdout: "",
    stderr: "Error: no todo with id 42.",
  });
  assert.deepEqual(run(["done", "42"], file), {
    code: 1,
    stdout: "",
    stderr: "Error: no todo with id 42.",
  });
  assert.deepEqual(load(file), before);
});

test("unknown command and help", () => {
  const file = tempFile();
  const res = run(["frobnicate"], file);
  assert.equal(res.code, 2);
  assert.match(res.stderr, /unknown command "frobnicate"/);
  assert.equal(run(["help"], file).stdout, USAGE);
  assert.equal(run([], file).stdout, USAGE);
  assert.match(USAGE, /--tag/);
  assert.match(USAGE, /--due/);
  assert.match(USAGE, /--overdue/);
  assert.equal(existsSync(file), false);
});

test("a corrupt store is an error and is not overwritten", () => {
  const file = tempFile();
  writeFileSync(file, "{not json");
  const res = run(["list"], file);
  assert.equal(res.code, 1);
  assert.match(res.stderr, /Could not parse/);
  assert.equal(run(["add", "nope"], file).code, 1);
  assert.equal(readFileSync(file, "utf8"), "{not json");
});

test("parseFileOption pulls --file out from anywhere before --", () => {
  assert.deepEqual(parseFileOption(["--file", "a.json", "add", "x"]), {
    file: "a.json",
    rest: ["add", "x"],
  });
  assert.deepEqual(parseFileOption(["list", "--file=b.json", "--tag", "work"]), {
    file: "b.json",
    rest: ["list", "--tag", "work"],
  });
  assert.deepEqual(parseFileOption(["--file", "a.json", "--file", "b.json", "list"]), {
    file: "b.json",
    rest: ["list"],
  });
  assert.deepEqual(parseFileOption(["add", "--", "--file", "c.json"]), {
    file: undefined,
    rest: ["add", "--file", "c.json"],
  });
  assert.throws(() => parseFileOption(["list", "--file"]), /--file requires a path/);
  assert.throws(() => parseFileOption(["--file", "--help"]), /--file requires a path/);
  assert.throws(() => parseFileOption(["--file="]), /--file requires a path/);
});

test("executable entrypoint filters by tag and writes the selected file", () => {
  const envFile = tempFile();
  const optFile = tempFile();
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const env = { ...process.env, TODO7_FILE: envFile };
  const exec = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { env, encoding: "utf8" });

  const add = exec("--file", optFile, "add", "from subprocess", "--tag", "cli", "--due", "1999-01-01");
  assert.equal(add.status, 0, add.stderr);
  assert.equal(add.stdout.trim(), "Added #1: from subprocess [cli] due 1999-01-01");
  assert.equal(exec("add", "env task", `--file=${optFile}`).status, 0);
  assert.deepEqual(
    load(optFile).todos.map((todo) => todo.text),
    ["from subprocess", "env task"],
  );
  assert.deepEqual(load(envFile).todos, []);

  const listed = exec("list", "--tag", "cli", "--file", optFile);
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /from subprocess/);
  assert.doesNotMatch(listed.stdout, /env task/);

  const overdue = exec("--file", optFile, "list", "--overdue");
  assert.match(overdue.stdout, /from subprocess/);
  assert.doesNotMatch(overdue.stdout, /env task/);

  const missing = exec("list", "--file");
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--file requires a path/);

  const bad = exec("done", "9");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /no todo with id 9/);
  assert.deepEqual(load(envFile).todos, []);
});

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { parseFileOption, run } from "../src/cli.ts";
import { load, resolveStorePath, save, type Todo } from "../src/store.ts";
import { tempFile } from "../tests/helpers.ts";

const FINAL_ID = Number.MAX_SAFE_INTEGER;

function todo(partial: Pick<Todo, "id" | "text"> & Partial<Todo>): Todo {
  return {
    done: false,
    tags: [],
    due: null,
    createdAt: "2026-12-06T00:00:00.000Z",
    priority: "normal",
    ...partial,
  };
}

test("the final safe id can be added and a further add leaves that file unchanged", () => {
  const file = tempFile();
  save(file, { nextId: FINAL_ID, todos: [] });
  assert.deepEqual(run(["add", "Final"], file), {
    code: 0,
    stdout: `Added #${FINAL_ID}: Final`,
    stderr: "",
  });
  assert.equal(load(file).todos[0].id, FINAL_ID);
  const atCeiling = readFileSync(file, "utf8");
  assert.equal(JSON.parse(atCeiling).nextId, FINAL_ID + 1);
  assert.deepEqual(run(["add", "Overflow"], file), {
    code: 1,
    stdout: "",
    stderr: `Error: Cannot add a todo: the next id ${FINAL_ID + 1} is too large.`,
  });
  assert.equal(readFileSync(file, "utf8"), atCeiling);

  const alongside = tempFile();
  save(alongside, {
    nextId: FINAL_ID + 1,
    todos: [todo({ id: 4, text: "kept" }), todo({ id: FINAL_ID, text: "final" })],
  });
  assert.equal(run(["remove", String(FINAL_ID)], alongside).stdout, `Removed #${FINAL_ID}: final`);
  assert.equal(run(["add", "Next"], alongside).stdout, "Added #5: Next");
  assert.deepEqual(load(alongside).todos.map((item) => item.id), [4, 5]);

  assert.equal(run(["remove", String(FINAL_ID)], file).stdout, `Removed #${FINAL_ID}: Final`);
  assert.equal(run(["add", "Restart"], file).stdout, "Added #1: Restart");
  assert.deepEqual(load(file).todos.map((item) => [item.id, item.text]), [[1, "Restart"]]);
});

test("done and remove reject nondecimal ids and leave the store unchanged", () => {
  const file = tempFile();
  save(file, { nextId: 2, todos: [todo({ id: 1, text: "Keep" })] });
  const before = readFileSync(file, "utf8");
  for (const value of ["0", "+1", "-1", "1.0", "1e2", "0x10", " 1", "1 ", "NaN"]) {
    for (const command of ["done", "remove"]) {
      const result = run([command, value], file);
      assert.equal(result.code, 2, `${command} ${value}`);
      assert.equal(result.stdout, "");
      assert.ok(result.stderr.includes(`${command} id must be a positive integer; got "${value}".`));
    }
  }
  for (const value of ["01", "00"]) {
    for (const command of ["done", "remove"]) {
      const result = run([command, value], file);
      assert.equal(result.code, 2, `${command} ${value}`);
      assert.ok(result.stderr.includes(`${command} id must not have leading zeros; got "${value}".`));
    }
  }
  for (const command of ["done", "remove"]) {
    const result = run([command, "9007199254740992"], file);
    assert.equal(result.code, 2);
    assert.ok(result.stderr.includes(`${command} id is too large; got "9007199254740992".`));
  }
  assert.match(run(["done", "1", "2"], file).stderr, /done takes one id, but got 2 arguments/);
  assert.deepEqual(run(["remove", "42"], file), {
    code: 1,
    stdout: "",
    stderr: "Error: no todo with id 42.",
  });
  assert.equal(readFileSync(file, "utf8"), before);
});

test("task text trims surrounding whitespace and rejects internal controls", () => {
  const file = tempFile();
  assert.equal(run(["add", "  spaced  name  "], file).stdout, "Added #1: spaced  name");
  assert.equal(run(["add", "\thello\n"], file).stdout, "Added #2: hello");
  assert.equal(run(["add", "a", "", "b"], file).stdout, "Added #3: a  b");
  const maxText = "x".repeat(500);
  assert.equal(run(["add", `  ${maxText}  `], file).stdout, `Added #4: ${maxText}`);
  assert.deepEqual(
    load(file).todos.map((item) => item.text),
    ["spaced  name", "hello", "a  b", maxText],
  );
  const before = readFileSync(file, "utf8");
  const tooLong = "y".repeat(501);
  for (const args of [["add", "   "], ["add", " ", "\t"], ["add", "hello\tworld"], ["add", "del\u007f"], ["add", "nul\u0000"], ["add", tooLong]]) {
    const result = run(args, file);
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /blank or whitespace-only|control characters|maximum is 500/);
  }
  assert.equal(readFileSync(file, "utf8"), before);
});

test("tags accept a 40-character token and reject length, shape, and non-ASCII tags", () => {
  const file = tempFile();
  const longest = `a${"b".repeat(39)}`;
  assert.equal(longest.length, 40);
  assert.equal(
    run(["add", "café ☕", "--tag", longest, "--tag", "9-b_c"], file).stdout,
    `Added #1: café ☕ [${longest}, 9-b_c]`,
  );
  const before = readFileSync(file, "utf8");
  for (const tag of [`a${"b".repeat(40)}`, "-no", "_no", "é", "bad tag"]) {
    const result = run(["add", "nope", "--tag", tag], file);
    assert.equal(result.code, 2, tag);
    assert.match(result.stderr, /invalid tag/);
    assert.equal(result.stdout, "");
  }
  assert.equal(readFileSync(file, "utf8"), before);
});

test("comma-separated tags trim, keep the first spelling, and reject an empty piece", () => {
  const file = tempFile();
  assert.equal(
    run(["add", "tags", "--tag", " Work , work , home ", "--tag", "HOME"], file).stdout,
    "Added #1: tags [Work, home]",
  );
  assert.deepEqual(load(file).todos[0].tags, ["Work", "home"]);
  const before = readFileSync(file, "utf8");
  const nine = Array.from({ length: 9 }, (_, index) => `n${index}`);
  const tooMany = run(["add", "too-many", ...nine.flatMap((tag) => ["--tag", tag])], file);
  assert.equal(tooMany.code, 2);
  assert.match(tooMany.stderr, /too many tags: a todo can have at most 8/);
  const emptyPiece = run(["add", "nope", "--tag", "home,"], file);
  assert.equal(emptyPiece.code, 2);
  assert.match(emptyPiece.stderr, /invalid tag in "home,": tags must not be empty/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("due dates accept real calendar days and compare exclusively around today", () => {
  const file = tempFile();
  const today = "2026-12-06";
  for (const [text, due] of [
    ["leap", "2024-02-29"],
    ["century", "2000-02-29"],
    ["y100", "0100-01-01"],
    ["today", "2026-12-06"],
    ["past", "2026-12-05"],
    ["future", "2026-12-07"],
  ] as const) {
    assert.equal(run(["add", text, "--due", due], file).code, 0, due);
  }
  const before = readFileSync(file, "utf8");
  for (const due of ["2026-12-6", "2026-12-06 "]) {
    const result = run(["add", "bad", "--due", due], file);
    assert.equal(result.code, 2, due);
    assert.match(result.stderr, /--due must be YYYY-MM-DD with no extra characters/);
  }
  for (const due of ["1900-02-29", "2026-02-29", "0099-12-31", "0001-01-01"]) {
    const result = run(["add", "bad", "--due", due], file);
    assert.equal(result.code, 2, due);
    assert.match(result.stderr, /--due is not a real calendar date/);
  }
  assert.equal(readFileSync(file, "utf8"), before);

  const overdue = run(["list", "--overdue"], file, { today }).stdout;
  for (const text of ["leap", "century", "y100", "past"]) assert.match(overdue, new RegExp(`\\b${text}\\b`));
  assert.doesNotMatch(overdue, /\btoday\b/);
  assert.doesNotMatch(overdue, /\bfuture\b/);
  assert.match(run(["list", "--due-on", today], file).stdout, /\btoday\b/);
  assert.doesNotMatch(run(["list", "--due-before", today], file).stdout, /\btoday\b/);
  assert.match(run(["list", "--due-before", today], file).stdout, /\bpast\b/);
  assert.match(run(["list", "--due-after", today], file).stdout, /\bfuture\b/);
  assert.doesNotMatch(run(["list", "--due-after", today], file).stdout, /\btoday\b/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("double dash keeps option-like words as text and rejects them as list positionals", () => {
  const file = tempFile();
  assert.equal(
    run(["add", "--", "--tag", "work", "--due", "2026-12-15"], file).stdout,
    "Added #1: --tag work --due 2026-12-15",
  );
  assert.deepEqual(load(file).todos[0].tags, []);
  assert.equal(load(file).todos[0].due, null);
  const before = readFileSync(file, "utf8");
  const listed = run(["list", "--", "--tag", "work"], file);
  assert.equal(listed.code, 2);
  assert.match(listed.stderr, /list does not take positional arguments/);
  assert.equal(readFileSync(file, "utf8"), before);

  const missing = tempFile();
  assert.equal(run(["list", "--", "--overdue"], missing).code, 2);
  assert.equal(existsSync(missing), false);
});

test("the last --file wins and only the equals form accepts a dash-leading name", () => {
  const dir = dirname(tempFile("anchor.json"));
  const first = join(dir, "first.json");
  const second = join(dir, "second.json");
  const envFile = join(dir, "env.json");
  const parsed = parseFileOption(["--file", first, "add", "Last", "wins", `--file=${second}`]);
  assert.equal(parsed.file, second);
  assert.deepEqual(parsed.rest, ["add", "Last", "wins"]);
  const selected = resolveStorePath({ file: parsed.file, env: { TODO7_FILE: envFile }, home: dir });
  assert.equal(selected, resolve(second));
  assert.equal(run(parsed.rest, selected).stdout, "Added #1: Last wins");
  assert.equal(existsSync(first), false);
  assert.equal(existsSync(envFile), false);
  assert.equal(existsSync(join(dir, ".todo7.json")), false);

  assert.equal(parseFileOption(["--file=--todos.json", "list"]).file, "--todos.json");
  assert.throws(() => parseFileOption(["--file", "--todos.json"]), /--file requires a path/);
  assert.throws(() => parseFileOption(["--file="]), /--file requires a path/);
  assert.deepEqual(parseFileOption(["add", "--", "--file", second]), {
    file: undefined,
    rest: ["add", "--file", second],
  });
  assert.equal(resolveStorePath({ env: { TODO7_FILE: "" }, home: dir }), join(dir, ".todo7.json"));
  assert.equal(resolveStorePath({ env: { TODO7_FILE: envFile }, home: dir }), resolve(envFile));
  assert.equal(resolveStorePath({ env: { TODO7_FILE: "   " }, home: dir }), resolve("   "));
});

test("removing the only todo keeps the next id", () => {
  const file = tempFile();
  assert.equal(run(["add", "First"], file).stdout, "Added #1: First");
  assert.equal(run(["remove", "1"], file).stdout, "Removed #1: First");
  assert.deepEqual(load(file), { nextId: 2, todos: [] });
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["list"], file), { code: 0, stdout: "No todos.", stderr: "" });
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(run(["add", "Second"], file).stdout, "Added #2: Second");
  assert.equal(load(file).nextId, 3);
});

test("list and help do not create or repair files, including blank and corrupt stores", () => {
  const missing = tempFile();
  assert.deepEqual(run(["list"], missing), { code: 0, stdout: "No todos.", stderr: "" });
  assert.equal(run(["help"], missing).code, 0);
  assert.match(run(["help", "extra"], missing).stderr, /help does not take arguments/);
  assert.equal(run(["done", "1"], missing).code, 1);
  assert.equal(run(["remove", "1"], missing).code, 1);
  assert.equal(existsSync(missing), false);

  const blank = tempFile();
  writeFileSync(blank, " \n\t");
  assert.equal(run(["list"], blank).stdout, "No todos.");
  assert.equal(readFileSync(blank, "utf8"), " \n\t");

  const broken = tempFile();
  writeFileSync(broken, "{not json");
  assert.match(run(["list"], broken).stderr, /Could not parse/);
  assert.equal(run(["add", "nope"], broken).code, 1);
  assert.match(run(["help"], broken).stdout, /Usage: todo7/);
  assert.equal(readFileSync(broken, "utf8"), "{not json");
});

test("load raises a low nextId on add and rejects duplicate or invalid records in place", () => {
  const file = tempFile();
  save(file, { nextId: 1, todos: [todo({ id: 5, text: "existing" })] });
  assert.equal(run(["add", "next"], file).stdout, "Added #6: next");
  assert.equal(load(file).nextId, 7);
  assert.deepEqual(load(file).todos.map((item) => item.id), [5, 6]);

  const cases: Array<{ body: unknown; pattern: RegExp }> = [
    {
      body: {
        nextId: 3,
        todos: [todo({ id: 1, text: "a" }), todo({ id: 1, text: "b" })],
      },
      pattern: /duplicate id 1/,
    },
    {
      body: { todos: [{ id: 1, text: "x", done: false, tags: [], due: "2026-02-31", createdAt: "" }] },
      pattern: /invalid due date/,
    },
    {
      body: { todos: [{ id: 1, text: "x", done: false, tags: ["Bad Tag"], due: null }] },
      pattern: /invalid tags/,
    },
    {
      body: { todos: [{ id: "1", text: "x", done: false }] },
      pattern: /invalid id/,
    },
  ];
  for (const { body, pattern } of cases) {
    const target = tempFile();
    const text = JSON.stringify(body);
    writeFileSync(target, text);
    const listed = run(["list"], target);
    assert.equal(listed.code, 1);
    assert.match(listed.stderr, pattern);
    assert.equal(run(["add", "x"], target).code, 1);
    assert.equal(readFileSync(target, "utf8"), text);
  }
});

test("done on an already completed todo saves the same record fields", () => {
  const file = tempFile();
  assert.equal(run(["add", "task", "--tag", "work", "--due", "2026-12-20"], file).code, 0);
  assert.equal(run(["done", "1"], file).stdout, "Completed #1: task");
  const after = load(file);
  const before = readFileSync(file, "utf8");
  assert.equal(run(["done", "1"], file).stdout, "Completed #1: task");
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(load(file), after);
  assert.equal(after.todos[0].done, true);
  assert.deepEqual(after.todos[0].tags, ["work"]);
  assert.equal(after.todos[0].due, "2026-12-20");
});

test("combined list filters are AND and do not rewrite a repairable nextId", () => {
  const file = tempFile();
  save(file, {
    nextId: 1,
    todos: [
      todo({ id: 1, text: "overdue work", tags: ["work"], due: "2026-12-05" }),
      todo({ id: 2, text: "done work", done: true, tags: ["work"], due: "2026-12-05" }),
      todo({ id: 3, text: "overdue home", tags: ["home"], due: "2026-12-05" }),
      todo({ id: 4, text: "untimed", tags: ["work"] }),
    ],
  });
  const before = readFileSync(file, "utf8");
  const matched = run(
    ["list", "--pending", "--tag", "work", "--due-on", "2026-12-05", "--overdue"],
    file,
    { today: "2026-12-06" },
  );
  assert.equal(matched.code, 0);
  assert.match(matched.stdout, /overdue work/);
  assert.doesNotMatch(matched.stdout, /done work|overdue home|untimed/);
  assert.equal(
    run(["list", "--due-on", "2026-12-05", "--due-before", "2026-12-05"], file).stdout,
    "No todos.",
  );
  assert.equal(run(["list", "--done", "--overdue"], file, { today: "2026-12-06" }).stdout, "No todos.");
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(JSON.parse(before).nextId, 1);
});

test("list preserves unknown JSON and embedded newlines, and done drops unknown fields", () => {
  const file = tempFile();
  const raw = {
    owner: "ada",
    nextId: 2,
    todos: [
      {
        id: 1,
        text: "line1\nline2",
        done: false,
        tags: ["work", "Work"],
        due: "2026-12-01",
        createdAt: "2026-12-06T00:00:00.000Z",
        note: "keep-me",
      },
    ],
  };
  writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
  const before = readFileSync(file, "utf8");
  const listed = run(["list"], file);
  assert.equal(listed.code, 0);
  assert.ok(listed.stdout.includes("line1\nline2"));
  assert.match(listed.stdout, /work, Work/);
  assert.equal(readFileSync(file, "utf8"), before);

  assert.equal(run(["done", "1"], file).stdout, "Completed #1: line1\nline2");
  const after = JSON.parse(readFileSync(file, "utf8")) as {
    owner?: string;
    nextId: number;
    todos: Array<Record<string, unknown>>;
  };
  assert.equal(after.owner, undefined);
  assert.deepEqual(Object.keys(after).sort(), ["nextId", "todos"]);
  assert.deepEqual(Object.keys(after.todos[0]).sort(), ["createdAt", "done", "due", "id", "priority", "tags", "text"]);
  assert.equal(after.todos[0].done, true);
  assert.equal(after.todos[0].text, "line1\nline2");
  assert.deepEqual(after.todos[0].tags, ["work", "Work"]);
});

test("add creates missing parent directories and repeated flags do not rewrite the store", () => {
  const file = join(tempFile("dir"), "nested", "todos.json");
  assert.equal(existsSync(dirname(file)), false);
  assert.equal(run(["add", "Nested"], file).stdout, "Added #1: Nested");
  assert.equal(load(file).todos[0].text, "Nested");
  const before = readFileSync(file, "utf8");
  const failures = [
    ["list", "--pending", "--pending"],
    ["list", "--overdue=yes"],
    ["list", "--all", "--done"],
    ["list", "--due"],
    ["add", "--tag"],
  ];
  for (const args of failures) {
    const result = run(args, file);
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.stdout, "");
  }
  assert.match(run(["list", "--overdue=yes"], file).stderr, /--overdue does not take a value/);
  assert.match(run(["list", "--all", "--done"], file).stderr, /choose only one of --all, --pending, or --done/);
  assert.match(run(["add", "--tag"], file).stderr, /--tag requires a value/);
  assert.match(run(["list"], dirname(file)).stderr, /the path is a directory, not a todo file/);
  assert.equal(readFileSync(file, "utf8"), before);
});

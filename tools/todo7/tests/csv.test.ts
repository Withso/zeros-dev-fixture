import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseTodoCsv } from "../src/csv.ts";
import { run } from "../src/cli.ts";
import { load, save, type Todo } from "../src/store.ts";
import { tempFile } from "./helpers.ts";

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

test("export prints CSV and does not create or modify the store", () => {
  const missing = tempFile();
  assert.deepEqual(run(["export"], missing), {
    code: 0,
    stdout: "text,done,tags,due,priority",
    stderr: "",
  });
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  save(file, {
    nextId: 1,
    todos: [
      todo({ id: 2, text: 'say "hi", now', tags: ["work", "home"], due: "2026-12-15" }),
      todo({ id: 4, text: "line1\nline2", done: true }),
    ],
  });
  const before = readFileSync(file, "utf8");
  assert.equal(
    run(["export"], file).stdout,
    [
      "text,done,tags,due,priority",
      '"say ""hi"", now",false,"work,home",2026-12-15,normal',
      '"line1\nline2",true,,,normal',
    ].join("\n"),
  );
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(run(["export", "extra"], file).code, 2);
  assert.match(run(["export", "--json"], file).stderr, /unknown option "--json"/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("import appends validated rows with new ids and preserves existing todos", () => {
  const file = tempFile();
  save(file, {
    nextId: 3,
    todos: [todo({ id: 1, text: "keep", tags: ["old"], due: "2026-01-01", done: true })],
  });
  const csv = join(dirname(file), "incoming.csv");
  writeFileSync(
    csv,
    [
      "text,done,tags,due",
      "Ship report,false,work,2026-12-15",
      "Buy milk,TRUE,\"home, errand\",",
      "\"say \"\"hi\"\", now\",false,,",
    ].join("\n"),
  );
  const result = run(["import", csv], file);
  assert.equal(result.stdout, "Imported 3 todos.");
  assert.equal(result.code, 0);
  const todos = load(file).todos;
  assert.equal(load(file).nextId, 6);
  assert.deepEqual(
    todos.map(({ createdAt, ...item }) => item),
    [
      { id: 1, text: "keep", done: true, tags: ["old"], due: "2026-01-01", priority: "normal" },
      { id: 3, text: "Ship report", done: false, tags: ["work"], due: "2026-12-15", priority: "normal" },
      { id: 4, text: "Buy milk", done: true, tags: ["home", "errand"], due: null, priority: "normal" },
      { id: 5, text: 'say "hi", now', done: false, tags: [], due: null, priority: "normal" },
    ],
  );
  assert.equal(todos[0].createdAt, "2026-12-06T00:00:00.000Z");
  assert.match(todos[1].createdAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(todos[1].createdAt, todos[2].createdAt);
  assert.equal(todos[2].createdAt, todos[3].createdAt);
});

test("a bad row, a bad header, or too many ids imports nothing", () => {
  const file = tempFile();
  save(file, { nextId: 2, todos: [todo({ id: 1, text: "keep" })] });
  const csv = join(dirname(file), "incoming.csv");
  const before = readFileSync(file, "utf8");
  const cases: Array<[string, RegExp]> = [
    ["text,done,tags,due\nGood,false,,\n,false,,\n", /row 3: task text cannot be blank/],
    ["text,done,tags,due\nGood,maybe,,\n", /row 2: done must be true or false/],
    ["text,done,tags,due\nGood,false,bad tag,\n", /row 2: invalid tag "bad tag"/],
    ["text,done,tags,due\nGood,false,,2026-02-31\n", /row 2: due is not a real calendar date/],
    ["name,quantity\nBolts,2\n", /row 1: expected header text,done,tags,due/],
    ["text,done,tags,due\nGood,false,work\n", /row 2: expected exactly 4 fields/],
    ['text,done,tags,due\n"unterminated,false,,\n', /unterminated quoted field/],
  ];
  for (const [body, pattern] of cases) {
    writeFileSync(csv, body);
    const result = run(["import", csv], file);
    assert.equal(result.code, 1, body);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, pattern);
    assert.match(result.stderr, new RegExp(`Invalid CSV file ${csv.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    assert.equal(readFileSync(file, "utf8"), before);
  }

  const ceilingFile = tempFile();
  const batch = join(dirname(ceilingFile), "batch.csv");
  writeFileSync(batch, "text,done,tags,due\nOne,false,,\nTwo,true,work,\n");
  save(ceilingFile, { nextId: Number.MAX_SAFE_INTEGER, todos: [] });
  const ceiling = readFileSync(ceilingFile, "utf8");
  const overflow = run(["import", batch], ceilingFile);
  assert.equal(overflow.code, 1);
  assert.match(overflow.stderr, /Not enough todo ids are available to import all rows/);
  assert.equal(readFileSync(ceilingFile, "utf8"), ceiling);

  writeFileSync(batch, "text,done,tags,due\nFinal,false,,\n");
  assert.equal(run(["import", batch], ceilingFile).stdout, "Imported 1 todo.");
  const atCeiling = readFileSync(ceilingFile, "utf8");
  writeFileSync(batch, "text,done,tags,due\nPast,false,,\n");
  const blocked = run(["import", batch], ceilingFile);
  assert.equal(blocked.code, 1);
  assert.match(blocked.stderr, /Not enough todo ids are available to import all rows/);
  assert.equal(readFileSync(ceilingFile, "utf8"), atCeiling);
});

test("header-only import is a no-op, and unreadable CSV is rejected", () => {
  const csv = join(dirname(tempFile("anchor.json")), "empty.csv");
  writeFileSync(csv, "\ufefftext,done,tags,due\n");
  const missing = tempFile();
  assert.deepEqual(run(["import", csv], missing), { code: 0, stdout: "Imported 0 todos.", stderr: "" });
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  save(file, { nextId: 4, todos: [todo({ id: 2, text: "keep" })] });
  const before = readFileSync(file, "utf8");
  assert.equal(run(["import", csv], file).stdout, "Imported 0 todos.");
  assert.equal(readFileSync(file, "utf8"), before);

  const absent = join(dirname(file), "missing.csv");
  const gone = run(["import", absent], file);
  assert.equal(gone.code, 1);
  assert.match(gone.stderr, /file does not exist/);
  const directory = dirname(file);
  assert.match(run(["import", directory], file).stderr, /the path is a directory/);
  const binary = join(dirname(file), "bad.csv");
  writeFileSync(binary, Buffer.from([0xff, 0xfe, 0x00]));
  assert.match(run(["import", binary], file).stderr, /valid UTF-8/);
  assert.equal(run(["import"], file).code, 2);
  assert.match(run(["import"], file).stderr, /import requires a CSV file path/);
  assert.match(run(["import", csv, "extra"], file).stderr, /import takes one CSV file path, but got 2 arguments/);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(parseTodoCsv("text,done,tags,due\n"), []);
});

test("exported CSV reimports the same text, status, tags, and due date", () => {
  const file = tempFile();
  run(["add", "Ship report", "--tag", "work", "--due", "2026-12-15"], file);
  run(["add", "Buy milk", "--tag", "home,errand"], file);
  run(["done", "2"], file);
  const exported = run(["export"], file);
  assert.equal(exported.code, 0, exported.stderr);
  const copy = tempFile();
  const csv = join(dirname(copy), "round.csv");
  writeFileSync(csv, `${exported.stdout}\n`);
  assert.equal(run(["import", csv], copy).stdout, "Imported 2 todos.");
  assert.deepEqual(
    load(copy).todos.map(({ id, createdAt, ...item }) => item),
    load(file).todos.map(({ id, createdAt, ...item }) => item),
  );

  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const outFile = join(dirname(copy), "from-cli.csv");
  const printed = spawnSync(process.execPath, [cli, "--file", file, "export"], { encoding: "utf8" });
  assert.equal(printed.status, 0, printed.stderr);
  writeFileSync(outFile, printed.stdout);
  const fresh = tempFile();
  const imported = spawnSync(process.execPath, [cli, "--file", fresh, "import", outFile], { encoding: "utf8" });
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.stdout.trim(), "Imported 2 todos.");
  assert.deepEqual(
    load(fresh).todos.map(({ id, createdAt, ...item }) => item),
    load(file).todos.map(({ id, createdAt, ...item }) => item),
  );
});

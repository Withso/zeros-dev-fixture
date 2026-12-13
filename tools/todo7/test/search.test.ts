import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { formatTodoTable } from "../src/format.ts";
import { save, type Todo } from "../src/store.ts";
import { tempFile } from "../tests/helpers.ts";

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

test("search matches task text without regard to case", () => {
  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "Ship REPORT", tags: ["home"] }),
    todo({ id: 2, text: "buy milk", done: true, tags: ["work"] }),
    todo({ id: 3, text: "Quarterly report draft" }),
  ];
  save(file, { nextId: 4, todos: rows });
  assert.equal(run(["search", "report"], file).stdout, formatTodoTable([rows[0], rows[2]]));
  assert.equal(run(["search", "SHIP"], file).stdout, formatTodoTable([rows[0]]));
  assert.equal(run(["search", "MILK"], file).stdout, formatTodoTable([rows[1]]));
  assert.equal(run(["search", "MILK"], file).stderr, "");
});

test("an empty search query is a usage error and does not write", () => {
  const missing = tempFile();
  for (const args of [["search"], ["search", ""], ["search", "   "], ["search", " ", "\t"]]) {
    const result = run(args, missing);
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Error: search requires some text; search text cannot be blank or whitespace-only/);
    assert.match(result.stderr, /Usage: todo7/);
  }
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  save(file, { nextId: 2, todos: [todo({ id: 1, text: "Ship report" })] });
  const before = readFileSync(file, "utf8");
  assert.equal(run(["search", " \t "], file).code, 2);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("search combines text with --tag and --due-before", () => {
  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "Ship report", tags: ["Work", "urgent"], due: "2026-12-10" }),
    todo({ id: 2, text: "Ship report", tags: ["work"], due: "2026-12-20" }),
    todo({ id: 3, text: "Ship report", tags: ["work", "urgent"] }),
    todo({ id: 4, text: "Ship report", tags: ["home"], due: "2026-12-01" }),
  ];
  save(file, { nextId: 5, todos: rows });
  const before = readFileSync(file, "utf8");
  assert.equal(
    run(["search", "ship", "--tag", "work", "--tag", "URGENT", "--due-before", "2026-12-15"], file).stdout,
    formatTodoTable([rows[0]]),
  );
  assert.equal(
    run(["search", "--due-before", "2026-12-31", "--tag", "work", "SHIP"], file).stdout,
    formatTodoTable([rows[0], rows[1]]),
  );
  assert.equal(readFileSync(file, "utf8"), before);
});

test("search prints No todos. when nothing matches", () => {
  const missing = tempFile();
  assert.deepEqual(run(["search", "report"], missing), { code: 0, stdout: "No todos.", stderr: "" });
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "Ship report", tags: ["work"], due: "2026-12-10" }),
    todo({ id: 2, text: "Buy milk", tags: ["home"], due: "2026-12-01" }),
  ];
  save(file, { nextId: 3, todos: rows });
  assert.equal(run(["search", "invoice"], file).stdout, "No todos.");
  assert.equal(run(["search", "ship", "--tag", "home"], file).stdout, "No todos.");
  assert.equal(run(["search", "ship", "--due-before", "2026-12-10"], file).stdout, "No todos.");
  assert.equal(run(["search", "milk", "--tag", "work", "--due-before", "2026-12-31"], file).stdout, "No todos.");
});

test("search joins several words with single spaces", () => {
  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "Ship report" }),
    todo({ id: 2, text: "Ship  report" }),
  ];
  save(file, { nextId: 3, todos: rows });
  assert.equal(run(["search", "ship", "report"], file).stdout, formatTodoTable([rows[0]]));
  assert.equal(run(["search", "Ship", "Report"], file).stdout, formatTodoTable([rows[0]]));
  assert.equal(run(["search", "ship  report"], file).stdout, formatTodoTable([rows[1]]));
});

test("search does not rewrite nextId or unknown fields", () => {
  const file = tempFile();
  const raw = `${JSON.stringify({
    owner: "ada",
    nextId: 1,
    todos: [{ id: 4, text: "Ship report", done: false, tags: ["work"], due: null, createdAt: "", note: "keep" }],
  }, null, 2)}\n`;
  writeFileSync(file, raw);
  assert.match(run(["search", "REPORT"], file).stdout, /Ship report/);
  assert.equal(readFileSync(file, "utf8"), raw);
});

test("every requested tag is required", () => {
  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "Ship report", tags: ["work", "urgent"], due: "2026-12-01" }),
    todo({ id: 2, text: "Ship report", tags: ["work"], due: "2026-12-01" }),
  ];
  save(file, { nextId: 3, todos: rows });
  assert.equal(run(["search", "ship", "--tag", "work,urgent"], file).stdout, formatTodoTable([rows[0]]));
  assert.equal(run(["search", "ship", "--tag", "work", "--tag", "home"], file).stdout, "No todos.");
});

test("a due date equal to --due-before is not a match", () => {
  const file = tempFile();
  const rows = [
    todo({ id: 1, text: "Ship report", tags: ["work"], due: "2026-12-10" }),
    todo({ id: 2, text: "Ship report", tags: ["work"], due: "2026-12-09" }),
  ];
  save(file, { nextId: 3, todos: rows });
  assert.equal(run(["search", "ship", "--tag", "work", "--due-before", "2026-12-10"], file).stdout, formatTodoTable([rows[1]]));
  assert.equal(run(["search", "ship", "--due-before", "2026-12-09"], file).stdout, "No todos.");
});

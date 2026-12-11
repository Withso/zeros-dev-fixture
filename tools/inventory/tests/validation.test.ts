import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { add } from "../src/commands/add.ts";
import { list } from "../src/commands/list.ts";
import { search } from "../src/commands/search.ts";
import { lowStock } from "../src/commands/low-stock.ts";
import { load, save } from "../src/store.ts";
import { UsageError } from "../src/validation.ts";
import { fixture } from "./helpers.ts";

test("add explains missing or extra arguments and how to quote names", t => {
  const { file } = fixture(t);
  for (const args of [[], ["Bolts"], ["Steel", "bolts", "2"]]) {
    assert.throws(() => add(args, file), { name: "Error", message: /Usage: add <name> <quantity>.*quote names/ });
    const result = run(["--file", file, "add", ...args]);
    assert.equal(result.code, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /add "Steel bolts" 4/);
    assert.equal(existsSync(file), false);
  }
});

test("blank item names report a specific error without creating a store", t => {
  const { file } = fixture(t);
  for (const name of ["", "   ", "\t\n", "\u00a0"]) {
    const result = run(["--file", file, "add", name, "1"]);
    assert.equal(result.code, 2);
    assert.equal(result.stderr, "Error: Item name cannot be blank or whitespace-only.");
    assert.equal(existsSync(file), false);
  }
});

test("item names reject control characters without modifying existing inventory", t => {
  const { file } = fixture(t);
  add(["Keep", "2"], file);
  const before = readFileSync(file, "utf8");
  for (const name of ["Steel\nbolts", "Steel\tbolts", "Bad\0name", "Bad\u001b[31m", "Bad\u007fname"]) {
    const result = run(["--file", file, "add", name, "1"]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /Item name cannot contain control characters/);
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("quantities report their range and reject nondecimal or unsafe values", t => {
  const { file } = fixture(t);
  for (const quantity of ["1e3", "0x10", "NaN", "Infinity", "+1", " 2 ", "9007199254740992"]) {
    const result = run(["--file", file, "add", "Bolts", quantity]);
    assert.equal(result.code, 2);
    assert.equal(result.stderr, `Error: Quantity must be a whole number from 0 to 9007199254740991; received ${JSON.stringify(quantity)}.`);
    assert.equal(existsSync(file), false);
  }
  add(["Maximum", "9007199254740991"], file);
  assert.equal(load(file).items[0].quantity, Number.MAX_SAFE_INTEGER);
});

test("remove rejects fractional, negative, and unsafe IDs with a useful range", t => {
  const { file } = fixture(t);
  add(["Keep", "2"], file);
  const before = readFileSync(file, "utf8");
  for (const id of ["1.5", "-1", "9007199254740992", "1e0"]) {
    const result = run(["--file", file, "remove", id]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /ID must be a whole number from 1 to 9007199254740991; received/);
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("list validates unexpected arguments before trying to read corrupt JSON", t => {
  const { file } = fixture(t);
  writeFileSync(file, "{bad");
  assert.throws(() => list(["extra"], file), UsageError);
  assert.deepEqual(run(["--file", file, "list", "extra"]), {
    code: 2, stdout: "", stderr: "Error: Usage: list (no arguments)",
  });
  assert.equal(readFileSync(file, "utf8"), "{bad");
});

test("search validates blank text and control characters before reading storage", t => {
  const { file } = fixture(t);
  writeFileSync(file, "{bad");
  for (const args of [[], ["  "], ["Steel\nbolts"], ["Bad\0query"]]) {
    assert.throws(() => search(args, file), UsageError);
    const result = run(["--file", file, "search", ...args]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /Search text cannot/);
    assert.equal(readFileSync(file, "utf8"), "{bad");
  }
});

test("low-stock validates fractional and unsafe thresholds and accepts the maximum", t => {
  const { file } = fixture(t);
  add(["Maximum", "9007199254740991"], file);
  const before = readFileSync(file, "utf8");
  for (const threshold of ["1.5", "1e3", "9007199254740992", ""]) {
    const result = run(["--file", file, "low-stock", threshold]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /Threshold must be a whole number from 0 to 9007199254740991/);
  }
  assert.match(lowStock(["9007199254740991"], file), /Maximum/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("explicit and environment paths reject whitespace-only and NUL values", t => {
  const { directory, file } = fixture(t);
  for (const path of ["   ", "bad\0path"]) {
    const options = { env: { INVENTORY_FILE: path }, home: directory };
    for (const args of [["--file", path, "list"], [`--file=${path}`, "list"], ["list"]]) {
      const result = run(args, options);
      assert.equal(result.code, 2);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /(--file path|INVENTORY_FILE).*(whitespace-only|NUL)/);
    }
    // An explicit valid path still takes precedence over an invalid environment value.
    assert.equal(run(["--file", file, "list"], options).code, 0);
    assert.equal(existsSync(file), false);
  }
});

test("exhausted IDs fail without changing the existing inventory", t => {
  const { file } = fixture(t);
  save(file, { nextId: Number.MAX_SAFE_INTEGER, items: [] });
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["--file", file, "add", "Too many", "1"]), {
    code: 1, stdout: "", stderr: "Error: No more item IDs are available.",
  });
  assert.equal(readFileSync(file, "utf8"), before);
});

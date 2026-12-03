import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import type { Result } from "../src/cli.ts";
import { sortItems } from "../src/sort.ts";
import type { SortKey } from "../src/sort.ts";
import { save } from "../src/store.ts";
import { fixture } from "./helpers.ts";

const inventory = { nextId: 9, items: [
  { id: 8, sku: "b", name: "bolt", quantity: 10 },
  { id: 5, sku: "A", name: "Bolt", quantity: 2 },
  { id: 3, name: "Bolt", quantity: 2 },
  { id: 7, sku: "a", name: "áBolt", quantity: 0 },
  { id: 1, name: "bolt", quantity: 10 },
  { id: 6, sku: "Z", name: "Other", quantity: 2 },
] };

function ids(result: Result): number[] {
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, "");
  return result.stdout.split("\n").slice(1).map(row => Number(row.split(/\s+/)[0]));
}

const expected: { key: SortKey; list: number[]; search: number[] }[] = [
  { key: "sku", list: [5, 6, 7, 8, 1, 3], search: [5, 7, 8, 1, 3] },
  { key: "name", list: [3, 5, 6, 1, 8, 7], search: [3, 5, 1, 8, 7] },
  { key: "quantity", list: [7, 3, 5, 6, 1, 8], search: [7, 3, 5, 1, 8] },
];

for (const order of expected) {
  test(`list and search sort by ${order.key} with deterministic ID ties`, t => {
    const { file } = fixture(t);
    save(file, inventory);
    const before = readFileSync(file, "utf8");
    const metadata = statSync(file, { bigint: true });
    assert.deepEqual(ids(run(["--file", file, "list", "--sort", order.key])), order.list);
    assert.deepEqual(ids(run(["--file", file, "search", "BOLT", `--sort=${order.key}`])), order.search);
    assert.deepEqual(ids(run(["--file", file, "search", "--sort", order.key, "bolt"])), order.search);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(statSync(file, { bigint: true }).mtimeNs, metadata.mtimeNs);
  });
}

test("sort tie ordering does not depend on input order and never mutates its input", () => {
  const items = Object.freeze(inventory.items.map(item => Object.freeze({ ...item })));
  for (const order of expected) {
    assert.deepEqual(sortItems(items, order.key).map(item => item.id), order.list);
    assert.deepEqual(sortItems([...items].reverse(), order.key).map(item => item.id), order.list);
  }
  assert.deepEqual(items.map(item => item.id), [8, 5, 3, 7, 1, 6]);
});

test("omitting sort preserves the original inventory order", t => {
  const { file } = fixture(t);
  save(file, inventory);
  assert.deepEqual(ids(run(["--file", file, "list"])), [8, 5, 3, 7, 1, 6]);
  assert.deepEqual(ids(run(["--file", file, "search", "bolt"])), [8, 5, 3, 7, 1]);
});

test("invalid sort keys are usage errors before reading storage", t => {
  const { file } = fixture(t);
  writeFileSync(file, "{invalid JSON");
  for (const key of ["id", "price", "SKU", "", " name", "name,quantity", "-quantity"]) {
    for (const args of [["list"], ["search", "bolt"]]) {
      const result = run(["--file", file, ...args, `--sort=${key}`]);
      assert.deepEqual(result, {
        code: 2, stdout: "", stderr: `Error: Invalid sort key ${JSON.stringify(key)}. Choose sku, name, or quantity.`,
      });
      assert.equal(readFileSync(file, "utf8"), "{invalid JSON");
    }
  }
});

test("missing and repeated sort options are rejected without creating inventory", t => {
  const { file } = fixture(t);
  for (const command of [["list"], ["search", "bolt"]]) {
    const missing = run(["--file", file, ...command, "--sort"]);
    assert.deepEqual(missing, { code: 2, stdout: "", stderr: "Error: --sort requires a key: sku, name, or quantity." });
    const repeated = run(["--file", file, ...command, "--sort", "name", "--sort=quantity"]);
    assert.deepEqual(repeated, { code: 2, stdout: "", stderr: "Error: --sort may only be specified once." });
  }
  assert.equal(existsSync(file), false);
});

test("double dash makes sort-like search terms literal and preserves option boundaries", t => {
  const { file } = fixture(t);
  save(file, { nextId: 3, items: [
    { id: 2, name: "--sort=name", quantity: 5 },
    { id: 1, name: "--sort quantity", quantity: 0 },
  ] });
  assert.deepEqual(ids(run(["--file", file, "search", "--", "--sort=name"])), [2]);
  assert.deepEqual(ids(run(["--file", file, "search", "--sort", "quantity", "--", "--sort"])), [1, 2]);
  assert.deepEqual(ids(run(["--file", file, "search", "--", "--sort", "quantity"])), [1]);
  const missing = run(["--file", file, "search", "--sort", "--", "quantity"]);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /--sort requires a key/);
  assert.equal(run(["--file", file, "list", "--", "--sort=name"]).code, 2);
});

test("sort does not satisfy missing search text and handles empty results", t => {
  const { file } = fixture(t);
  const missingText = run(["--file", file, "search", "--sort", "name"]);
  assert.equal(missingText.code, 2);
  assert.match(missingText.stderr, /Search text cannot be blank/);
  for (const order of expected) {
    for (const args of [["list"], ["search", "absent"]]) {
      assert.deepEqual(run(["--file", file, ...args, "--sort", order.key]), {
        code: 0, stdout: "No items.", stderr: "",
      });
    }
  }
  assert.equal(existsSync(file), false);
});

test("sort works through the executable with file options and multiword searches", t => {
  const { directory, file } = fixture(t);
  save(file, { nextId: 3, items: [
    { id: 2, sku: "B", name: "Steel bolts", quantity: 10 },
    { id: 1, sku: "A", name: "Steel bolts", quantity: 2 },
  ] });
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const envFile = join(directory, "environment.json");
  const options = { env: { ...process.env, HOME: directory, INVENTORY_FILE: envFile }, encoding: "utf8" as const };
  const result = spawnSync(process.execPath, [cli, "search", "Steel", "--sort=quantity", "bolts", "--file", file], options);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "ID  Quantity  Name\n1   2         Steel bolts\n2   10        Steel bolts\n");
  assert.equal(existsSync(envFile), false);
  const invalid = spawnSync(process.execPath, [cli, "--file", file, "list", "--sort", "price"], options);
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, "");
  assert.match(invalid.stderr, /Invalid sort key "price"/);
});

test("help documents sort keys, ordering, ties, and examples", () => {
  const result = run(["help"]);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /list \[--sort <key>\]/);
  assert.match(result.stdout, /sku, name, or quantity/);
  assert.match(result.stdout, /Ties use ascending IDs; missing SKUs sort last/);
  assert.match(result.stdout, /search bolts --sort quantity/);
});

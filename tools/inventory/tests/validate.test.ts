import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { fixture } from "./helpers.ts";

test("validate accepts populated and empty inventories without rewriting them", t => {
  const { directory, file } = fixture(t);
  for (const items of [[], [{ id: 2, sku: "BOLT", name: "Bolts", quantity: 0 }]]) {
    const raw = JSON.stringify({ nextId: 7, items, metadata: "keep" }) + "\n\n";
    writeFileSync(file, raw);
    const before = statSync(file);
    assert.deepEqual(run(["--file", file, "validate"]), {
      code: 0, stdout: `Valid inventory: ${items.length} item${items.length === 1 ? "" : "s"}.`, stderr: "",
    });
    assert.equal(readFileSync(file, "utf8"), raw);
    const after = statSync(file);
    assert.equal(after.ino, before.ino);
    assert.equal(after.mtimeMs, before.mtimeMs);
    assert.deepEqual(readdirSync(directory), ["inventory.json"]);
  }
});

test("validate treats a missing store as empty without creating directories", t => {
  const { directory } = fixture(t);
  const file = join(directory, "missing", "stock.json");
  assert.deepEqual(run(["validate"], { env: { INVENTORY_FILE: file } }), {
    code: 0, stdout: "Valid inventory: 0 items.", stderr: "",
  });
  assert.equal(existsSync(file), false);
  assert.deepEqual(readdirSync(directory), []);
});

test("validate rejects malformed, empty, and whitespace-only JSON without modifying it", t => {
  const { directory, file } = fixture(t);
  for (const raw of ["{bad", "", " \n\t ", '{"nextId":1,"items":[]']) {
    writeFileSync(file, raw);
    const result = run(["validate", "--file", file]);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.startsWith(`Error: Invalid inventory file ${file}: `));
    assert.equal(readFileSync(file, "utf8"), raw);
    assert.deepEqual(readdirSync(directory), ["inventory.json"]);
  }
});

test("validate reports invalid structure and records using the store's checks", t => {
  const { file } = fixture(t);
  const item = { id: 1, name: "Bolts", quantity: 0 };
  const cases: [unknown, RegExp][] = [
    [null, /positive nextId and an items array/],
    [{}, /positive nextId and an items array/],
    [{ nextId: 2, items: [null] }, /invalid item fields/],
    [{ nextId: 2, items: [{ ...item, name: " " }] }, /invalid item fields/],
    [{ nextId: 2, items: [{ ...item, quantity: -1 }] }, /invalid item fields/],
    [{ nextId: 2, items: [{ ...item, quantity: 1.5 }] }, /invalid item fields/],
    [{ nextId: 2, items: [item, item] }, /duplicate ID/],
    [{ nextId: 1, items: [item] }, /nextId would reuse an ID/],
    [{ nextId: 3, items: [{ ...item, sku: "B" }, { ...item, id: 2, sku: "B" }] }, /SKU must be a unique/],
  ];
  for (const [data, reason] of cases) {
    const raw = JSON.stringify(data);
    writeFileSync(file, raw);
    const result = run(["--file", file, "validate"]);
    assert.equal(result.code, 1, raw);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.includes(file));
    assert.match(result.stderr, reason);
    assert.equal(readFileSync(file, "utf8"), raw);
  }
});

test("validate reports filesystem errors without success output", t => {
  const { directory } = fixture(t);
  const result = run(["--file", directory, "validate"]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Could not read inventory.*EISDIR/);
  assert.deepEqual(readdirSync(directory), []);
});

test("invalid UTF-8 fails validation and cannot be silently rewritten by a mutation", t => {
  const { directory, file } = fixture(t);
  const raw = Buffer.concat([
    Buffer.from('{"nextId":2,"items":[{"id":1,"name":"Bolts'),
    Buffer.from([0xff]),
    Buffer.from('","quantity":1}]}'),
  ]);
  writeFileSync(file, raw);
  for (const args of [["validate"], ["adjust", "1", "+1"]]) {
    const result = run(["--file", file, ...args]);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.includes(`Invalid inventory file ${file}:`));
    assert.match(result.stderr, /utf-8/i);
    assert.deepEqual(readFileSync(file), raw);
    assert.deepEqual(readdirSync(directory), ["inventory.json"]);
  }
});

test("valid Unicode including a literal replacement character remains valid inventory", t => {
  const { file } = fixture(t);
  const data = { nextId: 2, items: [{ id: 1, name: "Boulons é 🔩 �", quantity: 0 }] };
  writeFileSync(file, JSON.stringify(data));
  assert.equal(run(["--file", file, "validate"]).code, 0);
  assert.equal(run(["--file", file, "adjust", "1", "+1"]).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
    ...data, items: [{ ...data.items[0], quantity: 1 }],
  });
});

test("validate rejects extra arguments before reading storage", t => {
  const { file } = fixture(t);
  writeFileSync(file, "broken JSON");
  for (const arg of ["extra", "--json"]) {
    assert.deepEqual(run(["--file", file, "validate", arg]), {
      code: 2, stdout: "", stderr: "Error: Usage: validate (no arguments)",
    });
  }
  assert.equal(readFileSync(file, "utf8"), "broken JSON");
});

test("validate executable exposes success, invalid-file, and usage exit statuses", t => {
  const { file } = fixture(t);
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const execute = (...args: string[]) => spawnSync(process.execPath, [cli, "--file", file, "validate", ...args], { encoding: "utf8" });
  writeFileSync(file, '{"nextId":1,"items":[]}');
  const success = execute();
  assert.equal(success.status, 0);
  assert.equal(success.stdout, "Valid inventory: 0 items.\n");
  assert.equal(success.stderr, "");
  writeFileSync(file, "");
  const invalid = execute();
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, "");
  assert.match(invalid.stderr, /Invalid inventory file/);
  const usage = execute("extra");
  assert.equal(usage.status, 2);
  assert.equal(usage.stdout, "");
  assert.match(usage.stderr, /Usage: validate/);
  assert.equal(readFileSync(file, "utf8"), "");
});

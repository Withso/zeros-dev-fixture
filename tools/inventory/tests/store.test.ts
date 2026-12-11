import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { load, save } from "../src/store.ts";
import { fixture } from "./helpers.ts";

test("loading a missing file returns empty data without creating it", t => {
  const { file } = fixture(t);
  assert.deepEqual(load(file), { nextId: 1, items: [] });
  assert.equal(existsSync(file), false);
});

test("save creates parent directories and round-trips inventory", t => {
  const { directory } = fixture(t);
  const file = join(directory, "nested", "stock.json");
  const data = { nextId: 2, items: [{ id: 1, name: "Steel bolts", quantity: 0 }] };
  save(file, data);
  assert.deepEqual(load(file), data);
  assert.ok(readFileSync(file, "utf8").endsWith("\n"));
  assert.deepEqual(readdirSync(join(directory, "nested")), ["stock.json"]);
});

test("load rejects malformed JSON, blank files, and invalid schemas", t => {
  const { file } = fixture(t);
  const item = { id: 1, name: "Bolts", quantity: 2 };
  const invalid = [
    "{bad", "", "  ", "null", "{}",
    JSON.stringify({ nextId: 2, items: [null] }),
    JSON.stringify({ nextId: 2, items: [{ ...item, quantity: -1 }] }),
    JSON.stringify({ nextId: 2, items: [{ ...item, quantity: 1.5 }] }),
    JSON.stringify({ nextId: 2, items: [{ ...item, name: "  " }] }),
    JSON.stringify({ nextId: 2, items: [item, item] }),
    JSON.stringify({ nextId: 1, items: [item] }),
  ];
  for (const raw of invalid) {
    writeFileSync(file, raw);
    assert.throws(() => load(file), /Invalid inventory file/);
    assert.equal(readFileSync(file, "utf8"), raw);
  }
});

test("invalid save does not replace existing data", t => {
  const { file } = fixture(t);
  save(file, { nextId: 1, items: [] });
  const before = readFileSync(file, "utf8");
  assert.throws(() => save(file, { nextId: 0, items: [] }), /positive nextId/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("read errors other than missing files are propagated", t => {
  const { directory } = fixture(t);
  assert.throws(() => load(directory), { code: "EISDIR" });
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { save } from "../src/store.ts";
import { fixture } from "./helpers.ts";

const inventory = { nextId: 5, items: [
  { id: 3, sku: "B", name: "Bolts", quantity: 5 },
  { id: 1, name: "BOLTS", quantity: 0 },
  { id: 4, sku: "C", name: 'Washer "large"', quantity: 6 },
] };

test("search JSON returns matching item objects, optional SKUs, and requested sort order", t => {
  const { file } = fixture(t);
  save(file, inventory);
  for (const args of [["bolts", "--json"], ["--json", "bolts"]]) {
    assert.deepEqual(run(["--file", file, "search", ...args]), {
      code: 0, stdout: JSON.stringify(inventory.items.slice(0, 2), null, 2), stderr: "",
    });
  }
  for (const args of [
    ["--json", "bolts", "--sort", "quantity"],
    ["--sort=name", "--json", "bolts"],
    ["bolts", "--sort", "quantity", "--json"],
  ]) {
    const result = run(["--file", file, "search", ...args]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [inventory.items[1], inventory.items[0]]);
  }
});

test("low-stock JSON retains inventory order, zero quantities, and inclusive thresholds", t => {
  const { file } = fixture(t);
  save(file, inventory);
  assert.deepEqual(run(["--file", file, "low-stock", "--json"]), {
    code: 0, stdout: JSON.stringify(inventory.items.slice(0, 2), null, 2), stderr: "",
  });
  for (const args of [["--json", "0"], ["0", "--json"]]) {
    const result = run(["--file", file, "low-stock", ...args]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [inventory.items[1]]);
  }
  const all = run(["--file", file, "low-stock", "6", "--json"]);
  assert.equal(all.code, 0, all.stderr);
  assert.deepEqual(JSON.parse(all.stdout), inventory.items);
});

test("human search and low-stock output is byte-for-byte unchanged", t => {
  const { file } = fixture(t);
  save(file, inventory);
  const expected = "ID  Quantity  Name\n3   5         Bolts\n1   0         BOLTS";
  assert.deepEqual(run(["--file", file, "search", "bolts"]), { code: 0, stdout: expected, stderr: "" });
  assert.deepEqual(run(["--file", file, "low-stock"]), { code: 0, stdout: expected, stderr: "" });
  assert.equal(run(["--file", file, "search", "absent"]).stdout, "No items.");
  save(file, { nextId: 1, items: [] });
  assert.equal(run(["--file", file, "low-stock"]).stdout, "No items.");
});

test("summary preserves its existing JSON schema, indentation, and human text", t => {
  const { file } = fixture(t);
  save(file, inventory);
  assert.deepEqual(run(["--file", file, "summary", "--json"]), {
    code: 0,
    stdout: '{\n  "totalSkus": 3,\n  "totalQuantity": 11,\n  "lowStockCount": 2,\n  "threshold": 5\n}',
    stderr: "",
  });
  assert.equal(run(["--file", file, "summary"]).stdout, "Total SKUs: 3\nTotal quantity: 11\nLow stock (quantity <= 5): 2");
});

test("empty JSON reports return arrays without creating a missing store", t => {
  const { directory } = fixture(t);
  const file = join(directory, "missing", "stock.json");
  for (const args of [["search", "absent", "--json"], ["low-stock", "--json"]]) {
    assert.deepEqual(run(["--file", file, ...args]), { code: 0, stdout: "[]", stderr: "" });
    assert.equal(existsSync(join(directory, "missing")), false);
  }
  const existing = join(directory, "stock.json");
  save(existing, { nextId: 2, items: [{ id: 1, name: "Full", quantity: 10 }] });
  assert.equal(run(["--file", existing, "low-stock", "--json"]).stdout, "[]");
  assert.equal(run(["--file", existing, "search", "absent", "--json"]).stdout, "[]");
});

test("JSON reports preserve stored text and extra item fields without rewriting storage", t => {
  const { directory, file } = fixture(t);
  const item = { id: 1, sku: 'A,"1"', name: 'Bolts\n"steel"\tpart', quantity: 0, location: "East" };
  save(file, { nextId: 2, items: [item] });
  const before = readFileSync(file, "utf8");
  const metadata = statSync(file, { bigint: true });
  for (const args of [["search", "bolts", "--json"], ["low-stock", "--json"]]) {
    const result = run(["--file", file, ...args]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [item]);
    assert.equal(result.stdout, JSON.stringify([item], null, 2));
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(statSync(file, { bigint: true }).mtimeNs, metadata.mtimeNs);
    assert.deepEqual(readdirSync(directory), ["inventory.json"]);
  }
  assert.equal(run(["--file", file, "search", "bolts"]).stdout, 'ID  Quantity  Name\n1   0         Bolts "steel" part');
});

test("JSON and sort options respect literal arguments after double dash", t => {
  const { file } = fixture(t);
  save(file, { nextId: 3, items: [
    { id: 2, name: "--json", quantity: 5 },
    { id: 1, name: "--json=false", quantity: 0 },
  ] });
  assert.equal(run(["--file", file, "search", "--", "--json"]).stdout, "ID  Quantity  Name\n2   5         --json\n1   0         --json=false");
  const sorted = run(["--file", file, "search", "--json", "--sort", "quantity", "--", "--json"]);
  assert.equal(sorted.code, 0, sorted.stderr);
  assert.deepEqual(JSON.parse(sorted.stdout).map((item: { id: number }) => item.id), [1, 2]);
  const literal = run(["--file", file, "search", "--json", "--", "--json=false"]);
  assert.equal(literal.code, 0, literal.stderr);
  assert.deepEqual(JSON.parse(literal.stdout).map((item: { id: number }) => item.id), [1]);
  assert.equal(run(["--file", file, "low-stock", "--", "--json"]).code, 2);
  const threshold = run(["--file", file, "low-stock", "--json", "--", "0"]);
  assert.equal(threshold.code, 0, threshold.stderr);
  assert.deepEqual(JSON.parse(threshold.stdout).map((item: { id: number }) => item.id), [1]);
});

test("invalid JSON options and malformed commands remain usage errors with empty stdout", t => {
  const { file } = fixture(t);
  writeFileSync(file, "{bad JSON");
  for (const command of [["search", "bolts"], ["low-stock"], ["summary"]]) {
    for (const flags of [["--json", "--json"], ["--json=false"]]) {
      const result = run(["--file", file, ...command, ...flags]);
      assert.equal(result.code, 2);
      assert.equal(result.stdout, "");
      if (command[0] === "summary" && flags[0] === "--json=false") {
        assert.equal(result.stderr, 'Error: Unknown summary option "--json=false". Use summary [threshold] [--json].');
      } else {
        assert.match(result.stderr, /--json may only be specified once|--json does not accept a value/);
      }
    }
  }
  for (const args of [
    ["search", "--json"], ["search", "bolts", "--sort", "--json", "name"],
    ["search", "bolts", "--json", "--sort", "--", "quantity"],
    ["low-stock", "--json", "-1"], ["low-stock", "--json", "1", "2"],
  ]) {
    const result = run(["--file", file, ...args]);
    assert.equal(result.code, 2, JSON.stringify(args));
    assert.equal(result.stdout, "");
    assert.doesNotMatch(result.stderr, /Invalid inventory file/);
  }
});

test("JSON report storage failures keep stdout empty and do not rewrite corrupt inventory", t => {
  const { file } = fixture(t);
  writeFileSync(file, "{bad JSON");
  for (const args of [["search", "bolts", "--json"], ["low-stock", "--json"]]) {
    const result = run(["--file", file, ...args]);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Invalid inventory file/);
    assert.equal(readFileSync(file, "utf8"), "{bad JSON");
  }
});

test("report executables emit only JSON with a final newline and use explicit file selection", t => {
  const { directory, file } = fixture(t);
  save(file, inventory);
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const envFile = join(directory, "environment.json");
  const options = { env: { ...process.env, HOME: directory, INVENTORY_FILE: envFile }, encoding: "utf8" as const };
  for (const args of [["search", "bolts", "--json"], ["low-stock", "--json"]]) {
    const result = spawnSync(process.execPath, [cli, ...args, "--file", file], options);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, JSON.stringify(inventory.items.slice(0, 2), null, 2) + "\n");
  }
  assert.equal(existsSync(envFile), false);
  const invalid = spawnSync(process.execPath, [cli, "--file", file, "low-stock", "--json", "-1"], options);
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, "");
  assert.match(invalid.stderr, /Threshold must be a whole number/);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { save } from "../src/store.ts";
import { fixture } from "./helpers.ts";

const inventory = { nextId: 8, items: [
  { id: 1, sku: "A", name: "Bolts", quantity: 0 },
  { id: 4, sku: "B", name: "Washers", quantity: 5 },
  { id: 7, name: "Bolts", quantity: 6 },
] };

test("summary reports zero totals for a missing store without creating directories", t => {
  const { directory } = fixture(t);
  const file = join(directory, "missing", "inventory.json");
  assert.deepEqual(run(["--file", file, "summary"]), {
    code: 0, stdout: "Total SKUs: 0\nTotal quantity: 0\nLow stock (quantity <= 5): 0", stderr: "",
  });
  const json = run(["--file", file, "summary", "--json"]);
  assert.equal(json.code, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { totalSkus: 0, totalQuantity: 0, lowStockCount: 0, threshold: 5 });
  assert.equal(existsSync(join(directory, "missing")), false);
  assert.deepEqual(readdirSync(directory), []);
});

test("summary of an empty existing store preserves its contents and metadata", t => {
  const { file } = fixture(t);
  const original = '{"nextId":19,"items":[]}';
  writeFileSync(file, original);
  const metadata = statSync(file, { bigint: true });
  const result = run(["--file", file, "summary", "0", "--json"]);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { totalSkus: 0, totalQuantity: 0, lowStockCount: 0, threshold: 0 });
  assert.equal(readFileSync(file, "utf8"), original);
  const after = statSync(file, { bigint: true });
  assert.equal(after.mtimeNs, metadata.mtimeNs);
  assert.equal(after.ino, metadata.ino);
});

test("populated summary counts keyed and unkeyed entries and includes threshold ties", t => {
  const { directory, file } = fixture(t);
  save(file, inventory);
  const before = readFileSync(file, "utf8");
  const metadata = statSync(file, { bigint: true });
  assert.deepEqual(run(["--file", file, "summary"]), {
    code: 0, stdout: "Total SKUs: 3\nTotal quantity: 11\nLow stock (quantity <= 5): 2", stderr: "",
  });
  const result = run(["--file", file, "summary", "--json"]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), { totalSkus: 3, totalQuantity: 11, lowStockCount: 2, threshold: 5 });
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(statSync(file, { bigint: true }).mtimeNs, metadata.mtimeNs);
  assert.deepEqual(readdirSync(directory), ["inventory.json"]);
});

test("summary accepts custom thresholds and counts zero-stock entries at zero", t => {
  const { file } = fixture(t);
  save(file, inventory);
  for (const [threshold, count] of [[0, 1], [4, 1], [5, 2], [6, 3], [Number.MAX_SAFE_INTEGER, 3]]) {
    for (const args of [[String(threshold), "--json"], ["--json", String(threshold)]]) {
      const result = run(["--file", file, "summary", ...args]);
      assert.equal(result.code, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), { totalSkus: 3, totalQuantity: 11, lowStockCount: count, threshold });
    }
  }
});

test("summary rejects invalid input before reading inventory", t => {
  const { file } = fixture(t);
  writeFileSync(file, "{bad JSON");
  for (const args of [
    ["-1"], ["1.5"], ["9007199254740992"], [""], ["1", "2"],
    ["--json", "--json"], ["--yaml"], ["--json=true"], ["--", "--json"],
  ]) {
    const result = run(["--file", file, "summary", ...args]);
    assert.equal(result.code, 2, JSON.stringify(args));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Error: /);
    assert.doesNotMatch(result.stderr, /Invalid inventory file/);
    assert.equal(readFileSync(file, "utf8"), "{bad JSON");
  }
});

test("summary accepts a literal numeric threshold after double dash", t => {
  const { file } = fixture(t);
  save(file, inventory);
  const result = run(["--file", file, "summary", "--json", "--", "0"]);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { totalSkus: 3, totalQuantity: 11, lowStockCount: 1, threshold: 0 });
});

test("summary rejects malformed inventory with empty stdout in JSON mode", t => {
  const { file } = fixture(t);
  writeFileSync(file, "{bad JSON");
  const result = run(["--file", file, "summary", "--json"]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Invalid inventory file/);
  assert.equal(readFileSync(file, "utf8"), "{bad JSON");
});

test("summary reports the maximum safe total exactly and rejects overflow", t => {
  const { file } = fixture(t);
  save(file, { nextId: 3, items: [
    { id: 1, name: "Large", quantity: Number.MAX_SAFE_INTEGER - 1 },
    { id: 2, name: "Small", quantity: 1 },
  ] });
  const exact = run(["--file", file, "summary", "--json"]);
  assert.equal(exact.code, 0, exact.stderr);
  assert.equal(JSON.parse(exact.stdout).totalQuantity, Number.MAX_SAFE_INTEGER);
  save(file, { nextId: 3, items: [
    { id: 1, name: "Large", quantity: Number.MAX_SAFE_INTEGER },
    { id: 2, name: "Small", quantity: 2 },
  ] });
  const before = readFileSync(file, "utf8");
  for (const flags of [[], ["--json"]]) {
    const result = run(["--file", file, "summary", ...flags]);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Total quantity exceeds the maximum safe integer/);
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("summary executable returns JSON from the selected file and documents usage", t => {
  const { directory, file } = fixture(t);
  save(file, inventory);
  const before = readFileSync(file, "utf8");
  const envFile = join(directory, "environment.json");
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const result = spawnSync(process.execPath, [cli, "summary", "0", "--json", "--file", file], {
    env: { ...process.env, HOME: directory, INVENTORY_FILE: envFile }, encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), { totalSkus: 3, totalQuantity: 11, lowStockCount: 1, threshold: 0 });
  assert.equal(existsSync(envFile), false);
  assert.equal(readFileSync(file, "utf8"), before);
  const help = run(["help"]);
  assert.match(help.stdout, /summary \[threshold\] \[--json\]/);
  assert.match(help.stdout, /summary 10 --json/);
});

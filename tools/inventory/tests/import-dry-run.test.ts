import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { load, save } from "../src/store.ts";
import { fixture } from "./helpers.ts";
import { planImport } from "../src/import-plan.ts";

test("dry-run previews legacy CSV including zero quantities without rewriting storage", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  save(file, { nextId: 3, items: [{ id: 2, name: "Keep", quantity: 8 }] });
  const before = readFileSync(file, "utf8");
  const metadata = statSync(file, { bigint: true });
  writeFileSync(source, "name,quantity\nZero,0\nOther,3\n");
  for (const args of [[source, "--dry-run"], ["--dry-run", source]]) {
    const result = run(["--file", file, "import", ...args]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Dry run: 2 added, 0 updated, 0 unchanged/);
    assert.match(result.stdout, /quantity=0/);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(statSync(file, { bigint: true }).mtimeNs, metadata.mtimeNs);
    assert.deepEqual(readdirSync(directory).sort(), ["incoming.csv", "inventory.json"]);
  }
});

test("dry-run never creates a missing destination or parent directories", t => {
  const { directory } = fixture(t);
  const source = join(directory, "incoming.csv");
  const target = join(directory, "missing", "inventory.json");
  writeFileSync(source, "name,quantity\nZero,0");
  const result = run(["--file", target, "import", source, "--dry-run"]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Dry run: 1 added/);
  assert.equal(existsSync(join(directory, "missing")), false);
});

test("dry-run validates the complete legacy CSV and reports no partial success", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  save(file, { nextId: 1, items: [] });
  const before = readFileSync(file, "utf8");
  writeFileSync(source, "name,quantity\nZero,0\nInvalid,-1");
  const result = run(["--file", file, "import", source, "--dry-run"]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /row 3: Quantity/);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("dry-run validates ID capacity and malformed option combinations", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  save(file, { nextId: Number.MAX_SAFE_INTEGER, items: [] });
  writeFileSync(source, "name,quantity\nZero,0");
  assert.equal(run(["--file", file, "import", source, "--dry-run"]).code, 1);
  for (const args of [["--dry-run"], [source, "--dry-run", "--dry-run"], [source, "--dry-run", "extra"]]) {
    assert.equal(run(["--file", file, "import", ...args]).code, 2);
  }
  assert.deepEqual(load(file), { nextId: Number.MAX_SAFE_INTEGER, items: [] });
});

test("SKU preview reports updates to zero, zero additions, and unchanged zero items", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  const data = { nextId: 5, items: [
    { id: 1, sku: "BOLT", name: "Old bolts", quantity: 8 },
    { id: 3, sku: "ZERO", name: "Empty", quantity: 0 },
    { id: 4, name: "Unkeyed", quantity: 7 },
  ] };
  save(file, data);
  const before = readFileSync(file, "utf8");
  const metadata = statSync(file, { bigint: true });
  writeFileSync(source, "sku,name,quantity\n BOLT ,New bolts,0\nNEW,New stock,0\nZERO,Empty,0");
  const result = run(["--file", file, "import", source, "--dry-run"]);
  assert.deepEqual(result, { code: 0, stderr: "", stdout: [
    "Dry run: 1 added, 1 updated, 1 unchanged.",
    'UPDATE SKU="BOLT" ID=1 name="Old bolts" -> "New bolts" quantity=8 -> 0',
    'ADD SKU="NEW" ID=5 name="New stock" quantity=0',
    'UNCHANGED SKU="ZERO" ID=3 name="Empty" quantity=0',
  ].join("\n") });
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(statSync(file, { bigint: true }).mtimeNs, metadata.mtimeNs);
  const applied = run(["--file", file, "import", source]);
  assert.equal(applied.code, 0, applied.stderr);
  assert.equal(applied.stdout, result.stdout.replace("Dry run:", "Imported:"));
  assert.deepEqual(load(file), { nextId: 6, items: [
    { id: 1, sku: "BOLT", name: "New bolts", quantity: 0 },
    data.items[1], data.items[2],
    { id: 5, sku: "NEW", name: "New stock", quantity: 0 },
  ] });
});

test("invalid later SKU rows leave earlier additions and updates unapplied in both modes", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  save(file, { nextId: 2, items: [{ id: 1, sku: "KEEP", name: "Keep", quantity: 6 }] });
  const before = readFileSync(file, "utf8");
  for (const bad of ["BAD,Invalid,-1", "BAD,Invalid,", "BAD,Invalid,1.5", '"Bad\nSKU",Invalid,1', "   ,Invalid,1", '"unclosed']) {
    writeFileSync(source, `sku,name,quantity\nKEEP,Updated,0\nNEW,New,0\n${bad}`);
    for (const flags of [[], ["--dry-run"]]) {
      const result = run(["--file", file, "import", source, ...flags]);
      assert.equal(result.code, 1, JSON.stringify(bad));
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /row 4:/);
      assert.equal(readFileSync(file, "utf8"), before);
      assert.deepEqual(readdirSync(directory).sort(), ["incoming.csv", "inventory.json"]);
    }
  }
});

test("duplicate SKUs are rejected atomically after trimming", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  save(file, { nextId: 2, items: [{ id: 1, sku: "A", name: "Original", quantity: 3 }] });
  const before = readFileSync(file, "utf8");
  for (const sku of ["A", "NEW"]) {
    writeFileSync(source, `sku,name,quantity\n${sku},First,0\n ${sku} ,Second,4`);
    for (const flags of [[], ["--dry-run"]]) {
      const result = run(["--file", file, "import", source, ...flags]);
      assert.equal(result.code, 1);
      assert.match(result.stderr, /row 3: duplicate SKU/);
      assert.equal(readFileSync(file, "utf8"), before);
    }
  }
});

test("SKU matching is case-sensitive and never matches unkeyed items by name", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  save(file, { nextId: 3, items: [
    { id: 1, sku: "BOLT", name: "Bolts", quantity: 5 },
    { id: 2, name: "Legacy", quantity: 8 },
  ] });
  writeFileSync(source, "sku,name,quantity\nbolt,Bolts,0\n,Legacy,0");
  assert.equal(run(["--file", file, "import", source]).code, 0);
  assert.deepEqual(load(file).items, [
    { id: 1, sku: "BOLT", name: "Bolts", quantity: 5 },
    { id: 2, name: "Legacy", quantity: 8 },
    { id: 3, sku: "bolt", name: "Bolts", quantity: 0 },
    { id: 4, name: "Legacy", quantity: 0 },
  ]);
});

test("update-only SKU imports work with exhausted IDs and no-op imports do not rewrite", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  save(file, { nextId: Number.MAX_SAFE_INTEGER, items: [{ id: 1, sku: "0", name: "Empty", quantity: 3 }] });
  writeFileSync(source, "sku,name,quantity\n0,Empty,0");
  assert.equal(run(["--file", file, "import", source, "--dry-run"]).code, 0);
  assert.equal(run(["--file", file, "import", source]).code, 0);
  assert.deepEqual(load(file), { nextId: Number.MAX_SAFE_INTEGER, items: [{ id: 1, sku: "0", name: "Empty", quantity: 0 }] });
  const metadata = statSync(file, { bigint: true });
  const result = run(["--file", file, "import", source]);
  assert.match(result.stdout, /Imported: 0 added, 0 updated, 1 unchanged/);
  assert.equal(statSync(file, { bigint: true }).mtimeNs, metadata.mtimeNs);
});

test("an ID-capacity failure prevents earlier SKU updates in both modes", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  save(file, { nextId: Number.MAX_SAFE_INTEGER, items: [{ id: 1, sku: "KEEP", name: "Keep", quantity: 8 }] });
  const before = readFileSync(file, "utf8");
  writeFileSync(source, "sku,name,quantity\nKEEP,Updated,0\nNEW,New,0");
  for (const flags of [[], ["--dry-run"]]) {
    const result = run(["--file", file, "import", source, ...flags]);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Not enough item IDs/);
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("SKU exports preserve quoted identifiers and mixed legacy entries on import", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "export.csv");
  const target = join(directory, "restored.json");
  const original = { nextId: 3, items: [
    { id: 1, sku: 'A,"1"', name: "Bolts, steel", quantity: 0 },
    { id: 2, name: "Legacy", quantity: 5 },
  ] };
  save(file, original);
  const exported = run(["--file", file, "export"]);
  assert.equal(exported.code, 0);
  assert.equal(exported.stdout, 'sku,name,quantity\r\n"A,""1""","Bolts, steel",0\r\n,Legacy,5');
  writeFileSync(source, exported.stdout);
  const result = run(["--file", target, "import", source]);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(load(target), original);
});

test("invalid or duplicate stored SKUs fail validation without modifying storage", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  writeFileSync(source, "sku,name,quantity\nA,Updated,0");
  const item = { id: 1, sku: "A", name: "Keep", quantity: 8 };
  const invalid = ["", " A ", 1, null, "A\nB"].map(sku => [{ ...item, sku }]);
  invalid.push([item, { ...item, id: 2 }]);
  for (const items of invalid) {
    const raw = JSON.stringify({ nextId: 3, items });
    writeFileSync(file, raw);
    for (const flags of [[], ["--dry-run"]]) {
      const result = run(["--file", file, "import", source, ...flags]);
      assert.equal(result.code, 1);
      assert.match(result.stderr, /item SKU must be a unique/);
      assert.equal(readFileSync(file, "utf8"), raw);
    }
  }
});

test("planning creates a separate inventory and preserves original objects", () => {
  const current = { nextId: 2, items: [{ id: 1, sku: "A", name: "Old", quantity: 3 }] };
  const plan = planImport(current, [
    { sku: "A", name: "Updated", quantity: 0 }, { sku: "B", name: "New", quantity: 0 },
  ]);
  assert.deepEqual(current, { nextId: 2, items: [{ id: 1, sku: "A", name: "Old", quantity: 3 }] });
  assert.deepEqual(plan.data, { nextId: 3, items: [
    { id: 1, sku: "A", name: "Updated", quantity: 0 }, { id: 2, sku: "B", name: "New", quantity: 0 },
  ] });
});

test("imports preserve existing top-level metadata and item properties", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  const data = {
    nextId: 3,
    metadata: { warehouse: "East", revision: 12 },
    items: [{ id: 2, sku: "A", name: "Old", quantity: 5, location: "Shelf 4" }],
  };
  save(file, data);
  writeFileSync(source, "sku,name,quantity\nA,Updated,0\nB,New,1");
  const before = readFileSync(file, "utf8");
  assert.equal(run(["--file", file, "import", source, "--dry-run"]).code, 0);
  assert.equal(readFileSync(file, "utf8"), before);
  const result = run(["--file", file, "import", source]);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
    nextId: 4,
    metadata: data.metadata,
    items: [
      { ...data.items[0], name: "Updated", quantity: 0 },
      { id: 3, sku: "B", name: "New", quantity: 1 },
    ],
  });
});

test("unknown import flags report usage errors without touching the store", t => {
  const { file } = fixture(t);
  for (const option of ["--dryrun", "--dry-run=false"]) {
    const result = run(["--file", file, "import", option]);
    assert.equal(result.code, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Unknown import option.*Use --dry-run to preview/);
    assert.equal(existsSync(file), false);
  }
});

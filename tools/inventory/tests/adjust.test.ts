import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { load, save } from "../src/store.ts";
import { fixture } from "./helpers.ts";

test("adjust applies positive and negative deltas while preserving other inventory data", t => {
  const { file } = fixture(t);
  const data = { nextId: 7, metadata: { warehouse: "East" }, items: [
    { id: 2, sku: "BOLT", name: "Steel bolts", quantity: 5, shelf: "A" },
    { id: 6, name: "Washers", quantity: 10 },
  ] };
  save(file, data);
  for (const [delta, before, after] of [["+3", 5, 8], ["2", 8, 10], ["-4", 10, 6]] as const) {
    assert.deepEqual(run(["--file", file, "adjust", "2", delta]), {
      code: 0, stdout: `Adjusted #2: Steel bolts (quantity: ${before} -> ${after})`, stderr: "",
    });
    assert.deepEqual(load(file), { ...data, items: [{ ...data.items[0], quantity: after }, data.items[1]] });
  }
});

test("adjust permits exact depletion to zero and rejects further depletion atomically", t => {
  const { file } = fixture(t);
  save(file, { nextId: 2, items: [{ id: 1, name: "Bolts", quantity: 5 }] });
  assert.equal(run(["--file", file, "adjust", "1", "-5"]).code, 0);
  assert.equal(load(file).items[0].quantity, 0);
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["--file", file, "adjust", "1", "-1"]), {
    code: 1, stdout: "", stderr: "Error: Cannot adjust #1: quantity would be negative (current: 0, delta: -1).",
  });
  assert.equal(readFileSync(file, "utf8"), before);
});

test("zero deltas preserve file bytes, timestamp, and inode", t => {
  const { directory, file } = fixture(t);
  const raw = '{"nextId":2,"items":[{"id":1,"name":"Bolts","quantity":5}]}';
  writeFileSync(file, raw);
  const before = statSync(file, { bigint: true });
  for (const delta of ["0", "+0", "-0"]) {
    assert.deepEqual(run(["--file", file, "adjust", "1", delta]), {
      code: 0, stdout: "Adjusted #1: Bolts (quantity: 5 -> 5)", stderr: "",
    });
    assert.equal(readFileSync(file, "utf8"), raw);
    assert.equal(statSync(file, { bigint: true }).mtimeNs, before.mtimeNs);
    assert.equal(statSync(file, { bigint: true }).ino, before.ino);
    assert.deepEqual(readdirSync(directory), ["inventory.json"]);
  }
});

test("invalid amounts return helpful usage errors before reading corrupt storage", t => {
  const { file } = fixture(t);
  writeFileSync(file, "{bad JSON");
  for (const delta of ["", " ", " 1", "1 ", "1.5", "1e3", "0x10", "NaN", "Infinity", "+", "--1", "+-1", "9007199254740992", "-9007199254740992"]) {
    const result = run(["--file", file, "adjust", "1", delta]);
    assert.deepEqual(result, {
      code: 2, stdout: "", stderr: `Error: Delta must be a whole number from -9007199254740991 to 9007199254740991; received ${JSON.stringify(delta)}.`,
    });
    assert.equal(readFileSync(file, "utf8"), "{bad JSON");
  }
});

test("adjust validates IDs and exact argument count without creating a store", t => {
  const { file } = fixture(t);
  for (const args of [[], ["1"], ["1", "2", "extra"], ["0", "1"], ["-1", "1"], ["1.5", "1"], ["abc", "1"], ["9007199254740992", "1"]]) {
    const result = run(["--file", file, "adjust", ...args]);
    assert.equal(result.code, 2, JSON.stringify(args));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Usage: adjust|ID must be a whole number/);
    assert.equal(existsSync(file), false);
  }
});

test("adjust rejects unknown IDs and never creates missing parent directories", t => {
  const { directory, file } = fixture(t);
  save(file, { nextId: 2, items: [{ id: 1, name: "Keep", quantity: 5 }] });
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["--file", file, "adjust", "9", "2"]), {
    code: 1, stdout: "", stderr: "Error: No item with ID 9.",
  });
  assert.equal(readFileSync(file, "utf8"), before);
  const missing = join(directory, "missing", "inventory.json");
  assert.equal(run(["--file", missing, "adjust", "1", "0"]).code, 1);
  assert.equal(existsSync(join(directory, "missing")), false);
});

test("adjust enforces safe totals and accepts the full signed delta range", t => {
  const { file } = fixture(t);
  save(file, { nextId: 2, items: [{ id: 1, name: "Bolts", quantity: 0 }] });
  assert.equal(run(["--file", file, "adjust", "1", "+9007199254740991"]).code, 0);
  assert.equal(load(file).items[0].quantity, Number.MAX_SAFE_INTEGER);
  const before = readFileSync(file, "utf8");
  const overflow = run(["--file", file, "adjust", "1", "1"]);
  assert.equal(overflow.code, 1);
  assert.equal(overflow.stdout, "");
  assert.match(overflow.stderr, /quantity would exceed 9007199254740991/);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(run(["--file", file, "adjust", "1", "-9007199254740991"]).code, 0);
  assert.equal(load(file).items[0].quantity, 0);
});

test("a partial temporary-file write failure leaves the original inventory intact", t => {
  const { directory, file } = fixture(t);
  save(file, { nextId: 2, items: [{ id: 1, name: "Bolts", quantity: 5 }] });
  const before = readFileSync(file, "utf8");
  const originalWrite = fs.writeFileSync;
  const failedWrite = t.mock.method(fs, "writeFileSync", (destination: fs.PathOrFileDescriptor) => {
    assert.equal(typeof destination, "number");
    originalWrite(destination, '{"partial":');
    throw Object.assign(new Error("EIO: simulated partial write failure"), { code: "EIO" });
  });
  syncBuiltinESMExports();
  t.after(() => { failedWrite.mock.restore(); syncBuiltinESMExports(); });

  const result = run(["--file", file, "adjust", "1", "-2"]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Could not save inventory .*while writing the temporary file: EIO: simulated partial write failure/);
  assert.match(result.stderr, /Inventory was not replaced/);
  assert.equal(failedWrite.mock.callCount(), 1);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(readdirSync(directory), ["inventory.json"]);
});

test("a failed atomic rename reports failure and cleans up the temporary file", t => {
  const { directory, file } = fixture(t);
  save(file, { nextId: 2, items: [{ id: 1, name: "Bolts", quantity: 5 }] });
  const before = readFileSync(file, "utf8");
  const failedRename = t.mock.method(fs, "renameSync", (source: fs.PathLike, destination: fs.PathLike) => {
    assert.equal(destination, file);
    assert.equal(JSON.parse(readFileSync(source, "utf8")).items[0].quantity, 7);
    throw Object.assign(new Error("EACCES: simulated rename failure"), { code: "EACCES" });
  });
  syncBuiltinESMExports();
  t.after(() => { failedRename.mock.restore(); syncBuiltinESMExports(); });

  const result = run(["--file", file, "adjust", "1", "+2"]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Could not save inventory .*while replacing the inventory file: EACCES: simulated rename failure/);
  assert.match(result.stderr, /Inventory was not replaced/);
  assert.equal(failedRename.mock.callCount(), 1);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(readdirSync(directory), ["inventory.json"]);
});

test("adjust refuses corrupt JSON without replacing it", t => {
  const { file } = fixture(t);
  writeFileSync(file, "{bad JSON");
  const result = run(["--file", file, "adjust", "1", "-1"]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Invalid inventory file/);
  assert.equal(readFileSync(file, "utf8"), "{bad JSON");
});

test("adjust executable selects the custom file and reports invalid amounts on stderr", t => {
  const { directory, file } = fixture(t);
  save(file, { nextId: 2, items: [{ id: 1, name: "Bolts", quantity: 5 }] });
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const envFile = join(directory, "environment.json");
  const options = { env: { ...process.env, HOME: directory, INVENTORY_FILE: envFile }, encoding: "utf8" as const };
  const adjusted = spawnSync(process.execPath, [cli, "adjust", "1", "-5", "--file", file], options);
  assert.equal(adjusted.status, 0, adjusted.stderr);
  assert.equal(adjusted.stdout.trim(), "Adjusted #1: Bolts (quantity: 5 -> 0)");
  assert.equal(adjusted.stderr, "");
  assert.equal(load(file).items[0].quantity, 0);
  const invalid = spawnSync(process.execPath, [cli, "--file", file, "adjust", "1", "1.5"], options);
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, "");
  assert.match(invalid.stderr, /Delta must be a whole number/);
  assert.equal(existsSync(envFile), false);
  const help = run(["help"]);
  assert.match(help.stdout, /adjust <id> <delta>/);
  assert.match(help.stdout, /adjust 1 \+5/);
  assert.match(help.stdout, /adjust 1 -2/);
});

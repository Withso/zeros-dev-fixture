import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { fixture } from "./helpers.ts";

test("add persists trimmed names, zero quantities, and consecutive IDs", t => {
  const { file } = fixture(t);
  assert.deepEqual(run(["--file", file, "add", "  Steel bolts  ", "0"]), {
    code: 0, stdout: "Added #1: Steel bolts (quantity: 0)", stderr: "",
  });
  assert.equal(run(["add", "Washers", "12", `--file=${file}`]).code, 0);
  assert.deepEqual(load(file), { nextId: 3, items: [
    { id: 1, name: "Steel bolts", quantity: 0 },
    { id: 2, name: "Washers", quantity: 12 },
  ] });
});

test("remove preserves other items and never reuses IDs", t => {
  const { file } = fixture(t);
  const exec = (...args: string[]) => run(["--file", file, ...args]);
  for (const name of ["A", "B", "C"]) assert.equal(exec("add", name, "3").code, 0);
  const before = load(file);
  assert.deepEqual(exec("remove", "2"), { code: 0, stdout: "Removed #2: B", stderr: "" });
  assert.deepEqual(load(file), { nextId: 4, items: [before.items[0], before.items[2]] });
  assert.equal(exec("add", "D", "1").code, 0);
  assert.deepEqual(load(file).items.map(item => item.id), [1, 3, 4]);
});

test("list displays all items in insertion order without changing storage", t => {
  const { file } = fixture(t);
  const exec = (...args: string[]) => run(["--file", file, ...args]);
  assert.equal(exec("add", "Steel bolts", "3").code, 0);
  assert.equal(exec("add", "Washers", "10").code, 0);
  const before = readFileSync(file, "utf8");
  assert.deepEqual(exec("list"), {
    code: 0, stdout: "ID  Quantity  Name\n1   3         Steel bolts\n2   10        Washers", stderr: "",
  });
  assert.equal(readFileSync(file, "utf8"), before);
});

test("search matches substrings without case sensitivity and leaves data unchanged", t => {
  const { file } = fixture(t);
  const exec = (...args: string[]) => run(["--file", file, ...args]);
  for (const name of ["Steel bolts", "Washers", "Brass BOLTS"]) assert.equal(exec("add", name, "8").code, 0);
  const before = readFileSync(file, "utf8");
  const result = exec("search", "BoLt");
  assert.equal(result.code, 0);
  assert.deepEqual(result.stdout.split("\n").slice(1).map(row => row.split(/\s{2,}/)), [
    ["1", "8", "Steel bolts"], ["3", "8", "Brass BOLTS"],
  ]);
  assert.equal(exec("search", "steel", "bolts").stdout.split("\n").length, 2);
  assert.equal(exec("search", "absent").stdout, "No items.");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("low-stock includes its threshold and zero stock, with default 5", t => {
  const { file } = fixture(t);
  const exec = (...args: string[]) => run(["--file", file, ...args]);
  for (const quantity of [0, 5, 6]) assert.equal(exec("add", `Stock ${quantity}`, String(quantity)).code, 0);
  const before = readFileSync(file, "utf8");
  const rows = (threshold?: string) => {
    const result = exec("low-stock", ...(threshold === undefined ? [] : [threshold]));
    assert.equal(result.code, 0);
    return result.stdout.split("\n").slice(1).map(row => row.split(/\s{2,}/)[0]);
  };
  assert.deepEqual(rows(), ["1", "2"]);
  assert.deepEqual(rows("0"), ["1"]);
  assert.deepEqual(rows("6"), ["1", "2", "3"]);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("read-only commands succeed on a missing store without creating it", t => {
  const { file } = fixture(t);
  for (const args of [["list"], ["search", "bolts"], ["low-stock"]]) {
    assert.deepEqual(run(["--file", file, ...args]), { code: 0, stdout: "No items.", stderr: "" });
    assert.equal(existsSync(file), false);
  }
});

test("invalid commands and arguments return usage errors without changing data", t => {
  const { file } = fixture(t);
  assert.equal(run(["--file", file, "add", "Keep", "2"]).code, 0);
  const before = readFileSync(file, "utf8");
  const invalid = [
    ["unknown"], ["add"], ["add", "  ", "2"], ["add", "A", "-1"],
    ["add", "A", "1.5"], ["add", "A", "9007199254740992"], ["add", "A", ""],
    ["add", "A", "1", "extra"], ["remove"], ["remove", "0"], ["remove", "x"],
    ["remove", "1", "extra"], ["list", "extra"], ["search"], ["search", "  "],
    ["low-stock", "-1"], ["low-stock", "1", "2"], ["help", "extra"],
  ];
  for (const args of invalid) {
    const result = run(["--file", file, ...args]);
    assert.equal(result.code, 2, JSON.stringify(args));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Error: /);
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("remove of an unknown ID returns a runtime error without deleting anything", t => {
  const { file } = fixture(t);
  assert.equal(run(["--file", file, "add", "Keep", "2"]).code, 0);
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["--file", file, "remove", "99"]), {
    code: 1, stdout: "", stderr: "Error: No item with ID 99.",
  });
  assert.equal(readFileSync(file, "utf8"), before);
});

test("file options reject missing and empty values", () => {
  for (const args of [["list", "--file"], ["--file=", "list"], ["--file", "", "list"], ["--file", "--help"]]) {
    assert.deepEqual(run(args), { code: 2, stdout: "", stderr: "Error: --file requires a path." });
  }
});

test("path precedence is explicit file, environment, then home", t => {
  const { directory, file } = fixture(t);
  const environmentFile = join(directory, "environment.json");
  const options = { env: { INVENTORY_FILE: environmentFile }, home: directory };
  assert.equal(run(["--file", file, "add", "Explicit", "1"], options).code, 0);
  assert.equal(existsSync(environmentFile), false);
  assert.equal(run(["add", "Environment", "1"], options).code, 0);
  assert.equal(run(["add", "Home", "1"], { env: {}, home: directory }).code, 0);
  assert.equal(load(file).items[0].name, "Explicit");
  assert.equal(load(environmentFile).items[0].name, "Environment");
  assert.equal(load(join(directory, ".inventory.json")).items[0].name, "Home");
});

test("double dash allows a literal --file item name", t => {
  const { file } = fixture(t);
  assert.equal(run(["--file", file, "add", "--", "--file", "2"]).code, 0);
  assert.equal(load(file).items[0].name, "--file");
});

test("help and omitted command do not read a corrupt store", t => {
  const { file } = fixture(t);
  writeFileSync(file, "not JSON");
  for (const command of [[], ["help"], ["-h"], ["--help"]]) {
    const result = run(["--file", file, ...command]);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /low-stock/);
    assert.equal(result.stderr, "");
  }
});

test("executable handles relative paths with spaces and reports storage errors", t => {
  const { directory } = fixture(t);
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const env = { ...process.env, HOME: directory, INVENTORY_FILE: join(directory, "env.json") };
  const exec = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: directory, env, encoding: "utf8" });
  const added = exec("--file", "custom stock.json", "add", "Steel bolts", "2");
  assert.equal(added.status, 0, added.stderr);
  assert.equal(added.stdout.trim(), "Added #1: Steel bolts (quantity: 2)");
  assert.equal(load(join(directory, "custom stock.json")).items[0].quantity, 2);
  assert.equal(existsSync(env.INVENTORY_FILE), false);
  const file = join(directory, "corrupt.json");
  writeFileSync(file, "{bad");
  const bad = exec("--file", file, "add", "Keep", "1");
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, "");
  assert.match(bad.stderr, /Error: Invalid inventory file/);
  assert.equal(readFileSync(file, "utf8"), "{bad");
  const usage = exec("nonsense");
  assert.equal(usage.status, 2);
  assert.equal(usage.stdout, "");
  assert.match(usage.stderr, /Unknown command/);
});

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { load, save } from "../src/store.ts";
import { fixture } from "../tests/helpers.ts";

test("the maximum safe quantity round-trips and matches the maximum threshold", t => {
  const { file } = fixture(t);
  const maximum = String(Number.MAX_SAFE_INTEGER);
  assert.deepEqual(run(["--file", file, "add", "Maximum stock", maximum]), {
    code: 0, stdout: `Added #1: Maximum stock (quantity: ${maximum})`, stderr: "",
  });
  assert.equal(load(file).items[0].quantity, Number.MAX_SAFE_INTEGER);
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["--file", file, "low-stock", String(Number.MAX_SAFE_INTEGER - 1)]), {
    code: 0, stdout: "No items.", stderr: "",
  });
  assert.deepEqual(run(["--file", file, "low-stock", maximum]), {
    code: 0, stdout: `ID  Quantity          Name\n1   ${maximum}  Maximum stock`, stderr: "",
  });
  assert.equal(readFileSync(file, "utf8"), before);
});

test("the final allocatable ID succeeds and exhaustion preserves the saved file", t => {
  const { file } = fixture(t);
  const finalId = Number.MAX_SAFE_INTEGER - 1;
  save(file, { nextId: finalId, items: [] });
  assert.deepEqual(run(["--file", file, "add", "Final item", "1"]), {
    code: 0, stdout: `Added #${finalId}: Final item (quantity: 1)`, stderr: "",
  });
  assert.deepEqual(load(file), {
    nextId: Number.MAX_SAFE_INTEGER,
    items: [{ id: finalId, name: "Final item", quantity: 1 }],
  });
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["--file", file, "add", "Overflow", "1"]), {
    code: 1, stdout: "", stderr: "Error: No more item IDs are available.",
  });
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(run(["--file", file, "remove", String(finalId)]), {
    code: 0, stdout: `Removed #${finalId}: Final item`, stderr: "",
  });
  assert.deepEqual(load(file), { nextId: Number.MAX_SAFE_INTEGER, items: [] });
  const afterRemoval = readFileSync(file, "utf8");
  assert.equal(run(["--file", file, "add", "Still exhausted", "1"]).code, 1);
  assert.equal(readFileSync(file, "utf8"), afterRemoval);
});

test("numeric commands reject nondecimal spellings without changing inventory", t => {
  const { file } = fixture(t);
  save(file, { nextId: 2, items: [{ id: 1, name: "Keep", quantity: 1 }] });
  const before = readFileSync(file, "utf8");
  for (const value of ["+1", "-0", "1.0", "1e3", "0x10", "1_000", " 1", "1 ", "NaN", "Infinity", "１"]) {
    for (const args of [["add", "Invalid", value], ["remove", value], ["low-stock", value]]) {
      const result = run(["--file", file, ...args]);
      assert.equal(result.code, 2, JSON.stringify(args));
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /must be a whole number from [01] to 9007199254740991; received/);
      assert.equal(readFileSync(file, "utf8"), before);
    }
  }
});

test("leading zeros are accepted for quantities, thresholds, and item IDs", t => {
  const { file } = fixture(t);
  assert.deepEqual(run(["--file", file, "add", "Padded", "0005"]), {
    code: 0, stdout: "Added #1: Padded (quantity: 5)", stderr: "",
  });
  assert.equal(load(file).items[0].quantity, 5);
  assert.deepEqual(run(["--file", file, "low-stock", "0005"]), {
    code: 0, stdout: "ID  Quantity  Name\n1   5         Padded", stderr: "",
  });
  assert.deepEqual(run(["--file", file, "remove", "0001"]), {
    code: 0, stdout: "Removed #1: Padded", stderr: "",
  });
  assert.deepEqual(load(file), { nextId: 2, items: [] });
});

test("duplicate trimmed names remain distinct entries rather than being restocked", t => {
  const { file } = fixture(t);
  assert.equal(run(["--file", file, "add", "  Bolts  ", "2"]).code, 0);
  assert.equal(run(["--file", file, "add", "Bolts", "7"]).code, 0);
  assert.deepEqual(load(file), { nextId: 3, items: [
    { id: 1, name: "Bolts", quantity: 2 },
    { id: 2, name: "Bolts", quantity: 7 },
  ] });
  assert.equal(run(["--file", file, "remove", "1"]).code, 0);
  assert.deepEqual(load(file).items, [{ id: 2, name: "Bolts", quantity: 7 }]);
});

test("removing the sole item does not reset the next assigned ID", t => {
  const { file } = fixture(t);
  assert.equal(run(["--file", file, "add", "First", "0"]).code, 0);
  assert.equal(run(["--file", file, "remove", "1"]).code, 0);
  assert.deepEqual(load(file), { nextId: 2, items: [] });
  assert.deepEqual(run(["--file", file, "list"]), { code: 0, stdout: "No items.", stderr: "" });
  assert.deepEqual(run(["--file", file, "add", "Second", "0"]), {
    code: 0, stdout: "Added #2: Second (quantity: 0)", stderr: "",
  });
  assert.deepEqual(load(file), { nextId: 3, items: [{ id: 2, name: "Second", quantity: 0 }] });
});

test("the last file option wins across both syntaxes and command positions", t => {
  const { directory } = fixture(t);
  const first = join(directory, "first.json");
  const second = join(directory, "second.json");
  const third = join(directory, "third.json");
  const environment = join(directory, "environment.json");
  const homeFile = join(directory, ".inventory.json");
  const options = { env: { INVENTORY_FILE: environment }, home: directory };
  assert.equal(run([
    "--file", first, "add", "Last wins", `--file=${second}`, "3", "--file", third,
  ], options).code, 0);
  assert.deepEqual(load(third).items, [{ id: 1, name: "Last wins", quantity: 3 }]);
  assert.equal(run(["--file", first, "add", "Equals wins", "4", `--file=${second}`], options).code, 0);
  assert.deepEqual(load(second).items, [{ id: 1, name: "Equals wins", quantity: 4 }]);
  for (const untouched of [first, environment, homeFile]) assert.equal(existsSync(untouched), false);
  assert.deepEqual(load(third).items, [{ id: 1, name: "Last wins", quantity: 3 }]);
});

test("double dash keeps an equals-style file option literal in names and searches", t => {
  const { directory, file } = fixture(t);
  const name = "--file=spare";
  assert.deepEqual(run(["--file", file, "add", "--", name, "2"]), {
    code: 0, stdout: `Added #1: ${name} (quantity: 2)`, stderr: "",
  });
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["--file", file, "search", "--", name]), {
    code: 0, stdout: `ID  Quantity  Name\n1   2         ${name}`, stderr: "",
  });
  assert.deepEqual(readdirSync(directory), ["inventory.json"]);
  assert.equal(readFileSync(file, "utf8"), before);
});

test("double dash still enforces command arity and numeric validation", t => {
  const { file } = fixture(t);
  save(file, { nextId: 2, items: [{ id: 1, name: "Keep", quantity: 2 }] });
  const before = readFileSync(file, "utf8");
  for (const args of [
    ["add", "--", "--file", "-1"],
    ["add", "--", "--file", "2", "extra"],
    ["remove", "--", "0"],
    ["list", "--", "--file=other.json"],
    ["low-stock", "--", "1.5"],
  ]) {
    const result = run(["--file", file, ...args]);
    assert.equal(result.code, 2, JSON.stringify(args));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^Error: /);
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("reports sanitize control whitespace in existing storage without modifying it", t => {
  const { file } = fixture(t);
  const name = "Line\nBreak\rTab\tPart";
  save(file, { nextId: 2, items: [{ id: 1, name, quantity: 1 }] });
  assert.equal(load(file).items[0].name, name);
  const before = readFileSync(file, "utf8");
  for (const args of [["list"], ["search", "bReAk"], ["low-stock", "1"]]) {
    assert.deepEqual(run(["--file", file, ...args]), {
      code: 0, stdout: "ID  Quantity  Name\n1   1         Line Break Tab Part", stderr: "",
    });
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("search lowercases accented names and treats regex punctuation literally", t => {
  const { file } = fixture(t);
  save(file, { nextId: 3, items: [
    { id: 1, name: "CAFÉ [M6].*", quantity: 3 },
    { id: 2, name: "Cafe M6 bolts", quantity: 4 },
  ] });
  const before = readFileSync(file, "utf8");
  for (const query of ["café", "[m6].*"]) {
    assert.deepEqual(run(["--file", file, "search", query]), {
      code: 0, stdout: "ID  Quantity  Name\n1   3         CAFÉ [M6].*", stderr: "",
    });
  }
  assert.deepEqual(run(["--file", file, "search", "cafe"]), {
    code: 0, stdout: "ID  Quantity  Name\n2   4         Cafe M6 bolts", stderr: "",
  });
  assert.equal(readFileSync(file, "utf8"), before);
});

test("removing from a missing nested store does not create its parent directories", t => {
  const { directory } = fixture(t);
  const parent = join(directory, "not-created", "nested");
  const file = join(parent, "stock.json");
  assert.deepEqual(run(["--file", file, "remove", "1"]), {
    code: 1, stdout: "", stderr: "Error: No item with ID 1.",
  });
  assert.equal(existsSync(parent), false);
  assert.deepEqual(readdirSync(directory), []);
});

test("unsafe or wrongly typed stored numbers are rejected without overwriting data", t => {
  const { file } = fixture(t);
  const item = { id: 1, name: "Keep", quantity: 2 };
  const invalid = [
    { nextId: "2", items: [item] },
    { nextId: 2.5, items: [item] },
    { nextId: Number.MAX_SAFE_INTEGER + 1, items: [item] },
    { nextId: 2, items: {} },
    { nextId: 2, items: [{ ...item, id: "1" }] },
    { nextId: 2, items: [{ ...item, id: 0 }] },
    { nextId: Number.MAX_SAFE_INTEGER, items: [{ ...item, id: Number.MAX_SAFE_INTEGER + 1 }] },
    { nextId: 2, items: [{ ...item, name: 123 }] },
    { nextId: 2, items: [{ ...item, quantity: "2" }] },
    { nextId: 2, items: [{ ...item, quantity: Number.MAX_SAFE_INTEGER + 1 }] },
  ];
  for (const data of invalid) {
    const raw = JSON.stringify(data);
    writeFileSync(file, raw);
    for (const args of [["list"], ["add", "New", "1"], ["remove", "1"]]) {
      const result = run(["--file", file, ...args]);
      assert.equal(result.code, 1, `${raw}: ${JSON.stringify(args)}`);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /Invalid inventory file/);
      assert.equal(readFileSync(file, "utf8"), raw);
    }
  }
});

test("a failed destination replacement removes its temporary file and preserves the destination", t => {
  const { directory, file } = fixture(t);
  mkdirSync(file);
  const sentinel = join(file, "keep.txt");
  writeFileSync(sentinel, "keep this data\n");
  assert.throws(() => save(file, { nextId: 1, items: [] }), /EISDIR|ENOTEMPTY|EEXIST|EPERM/);
  assert.equal(readFileSync(sentinel, "utf8"), "keep this data\n");
  assert.deepEqual(readdirSync(file), ["keep.txt"]);
  assert.deepEqual(readdirSync(directory), ["inventory.json"]);
});

test("invalid saves do not create missing parent directories", t => {
  const { directory } = fixture(t);
  const file = join(directory, "not-created", "nested", "stock.json");
  for (const quantity of [Number.NaN, Number.POSITIVE_INFINITY, -1, 0.5]) {
    assert.throws(() => save(file, {
      nextId: 2, items: [{ id: 1, name: "Invalid", quantity }],
    }), /invalid item fields/);
    assert.deepEqual(readdirSync(directory), []);
  }
});

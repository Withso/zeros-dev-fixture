import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { parseCsv, formatCsv } from "../src/csv.ts";
import { load, save } from "../src/store.ts";
import { fixture } from "./helpers.ts";

test("CSV parser handles quoted commas, escaped quotes, BOM, and line endings", () => {
  for (const ending of ["\n", "\r\n", "\r"]) {
    for (const trailing of ["", ending]) {
      assert.deepEqual(parseCsv('\ufeffname,quantity' + ending + '"Bolts, steel",4' + ending + '"A ""premium"" washer",0' + trailing), [
        ["name", "quantity"], ["Bolts, steel", "4"], ['A "premium" washer', "0"],
      ]);
    }
  }
});

test("CSV parser retains empty fields and embedded quoted newlines", () => {
  assert.deepEqual(parseCsv('"",\n"line\r\nbreak",2\n'), [["", ""], ["line\r\nbreak", "2"]]);
  assert.deepEqual(parseCsv("a,b,"), [["a", "b", ""]]);
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv('""'), [[""]]);
});

test("CSV parser rejects malformed quotes with a record number", () => {
  for (const row of ['"unfinished,2', 'un"quoted,2', '"closed"junk,2', '"closed" ,2']) {
    assert.throws(() => parseCsv(`name,quantity\n${row}`), /row 2:/);
  }
});

test("CSV formatting escapes commas and quotes and round-trips field content", () => {
  const rows = [["name", "quantity"], ["Bolts, steel", "4"], ['A "premium" washer', "0"]];
  assert.equal(formatCsv(rows), 'name,quantity\r\n"Bolts, steel",4\r\n"A ""premium"" washer",0');
  const special = [["", '"', "a\nb", "a\rb", "a,b"]];
  assert.deepEqual(parseCsv(formatCsv(special)), special);
});

test("import appends all CSV rows with fresh IDs and preserves existing items", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  const existing = { id: 2, name: "Keep", quantity: 10 };
  save(file, { nextId: 7, items: [existing] });
  writeFileSync(source, '\ufeffname,quantity\r\n"Bolts, steel",4\r\n"A ""premium"" washer",0\r\nKeep,3\r\n');
  assert.deepEqual(run(["--file", file, "import", source]), { code: 0, stdout: "Imported 3 items.", stderr: "" });
  assert.deepEqual(load(file), { nextId: 10, items: [
    existing,
    { id: 7, name: "Bolts, steel", quantity: 4 },
    { id: 8, name: 'A "premium" washer', quantity: 0 },
    { id: 9, name: "Keep", quantity: 3 },
  ] });
  assert.deepEqual(readdirSync(directory).sort(), ["incoming.csv", "inventory.json"]);
});

test("invalid later CSV records never partially import or consume IDs", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "bad.csv");
  save(file, { nextId: 4, items: [{ id: 3, name: "Keep", quantity: 9 }] });
  const before = readFileSync(file, "utf8");
  const badRows = [
    "Bad,-1", "Bad,1.5", "Bad,9007199254740992", "Bad,NaN", "Bad,",
    " ,1", ",1", "Bad", "Bad,1,extra", '"Bad\nname",1',
    '"Bad\tname",1', '"unterminated,1', 'Bad"quote,1', '"Bad"tail,1', "\n",
  ];
  for (const bad of badRows) {
    writeFileSync(source, `name,quantity\nValid first row,1\n${bad}`);
    const result = run(["--file", file, "import", source]);
    assert.equal(result.code, 1, JSON.stringify(bad));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Invalid CSV file .*row 3:/);
    assert.equal(readFileSync(file, "utf8"), before);
  }
});

test("invalid CSV does not create a missing store or its parent directories", t => {
  const { directory } = fixture(t);
  const source = join(directory, "bad.csv");
  const target = join(directory, "missing", "inventory.json");
  writeFileSync(source, "name,quantity\nValid,1\nInvalid,-1");
  assert.equal(run(["--file", target, "import", source]).code, 1);
  assert.equal(existsSync(join(directory, "missing")), false);
});

test("imports reject unsupported headers", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "bad-header.csv");
  for (const csv of ["", "\n", "Name,quantity\nBolts,2", "quantity,name\n2,Bolts", "id,name,quantity\n1,Bolts,2"]) {
    writeFileSync(source, csv);
    const result = run(["--file", file, "import", source]);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /row 1: expected header name,quantity/);
    assert.equal(existsSync(file), false);
  }
});

test("header-only import is a no-op for existing and missing stores", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "empty.csv");
  writeFileSync(source, "name,quantity\n");
  const args = ["--file", file, "import", source];
  assert.deepEqual(run(args), { code: 0, stdout: "Imported 0 items.", stderr: "" });
  assert.equal(existsSync(file), false);
  const original = '{"nextId":3,"items":[]}';
  writeFileSync(file, original);
  assert.equal(run(args).code, 0);
  assert.equal(readFileSync(file, "utf8"), original);
});

test("imports reject a batch that would exhaust the ID range without writing", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  save(file, { nextId: Number.MAX_SAFE_INTEGER - 1, items: [] });
  const before = readFileSync(file, "utf8");
  writeFileSync(source, "name,quantity\nFirst,1\nSecond,2");
  assert.deepEqual(run(["--file", file, "import", source]), {
    code: 1, stdout: "", stderr: "Error: Not enough item IDs are available to import all rows.",
  });
  assert.equal(readFileSync(file, "utf8"), before);
  writeFileSync(source, "name,quantity\nFinal,1");
  assert.equal(run(["--file", file, "import", source]).code, 0);
  assert.equal(load(file).nextId, Number.MAX_SAFE_INTEGER);
});

test("export produces only CSV and never modifies or creates inventory", t => {
  const { file } = fixture(t);
  assert.deepEqual(run(["--file", file, "export"]), { code: 0, stdout: "name,quantity", stderr: "" });
  assert.equal(existsSync(file), false);
  save(file, { nextId: 8, items: [
    { id: 2, name: "Bolts, steel", quantity: 4 },
    { id: 7, name: 'A "premium" washer', quantity: 0 },
  ] });
  const before = readFileSync(file, "utf8");
  assert.deepEqual(run(["--file", file, "export"]), {
    code: 0, stdout: 'name,quantity\r\n"Bolts, steel",4\r\n"A ""premium"" washer",0', stderr: "",
  });
  assert.equal(readFileSync(file, "utf8"), before);
});

test("CSV commands validate arguments and preserve corrupt JSON", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "incoming.csv");
  writeFileSync(source, "name,quantity\nValid,1");
  writeFileSync(file, "{bad JSON");
  for (const args of [["import"], ["import", source, "extra"], ["import", " "], ["export", "extra"]]) {
    assert.equal(run(["--file", file, ...args]).code, 2);
  }
  for (const args of [["import", source], ["export"]]) {
    const result = run(["--file", file, ...args]);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Invalid inventory file/);
    assert.equal(readFileSync(file, "utf8"), "{bad JSON");
  }
  const missing = run(["--file", file, "import", join(directory, "missing.csv")]);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /ENOENT/);
});

test("CSV subprocess export and import round-trip through custom paths", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "exported items.csv");
  const target = join(directory, "restored.json");
  const envFile = join(directory, "environment.json");
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const options = { cwd: directory, env: { ...process.env, HOME: directory, INVENTORY_FILE: envFile }, encoding: "utf8" as const };
  save(file, { nextId: 3, items: [
    { id: 1, name: 'Bolts, "steel"', quantity: 4 }, { id: 2, name: "Washers", quantity: 0 },
  ] });
  const exported = spawnSync(process.execPath, [cli, "--file", file, "export"], options);
  assert.equal(exported.status, 0, exported.stderr);
  assert.equal(exported.stderr, "");
  writeFileSync(source, exported.stdout);
  const imported = spawnSync(process.execPath, [cli, "import", "exported items.csv", `--file=${target}`], options);
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.stdout.trim(), "Imported 2 items.");
  assert.deepEqual(load(target), load(file));
  assert.equal(existsSync(envFile), false);
  const help = run(["help"]);
  assert.match(help.stdout, /import \.\/incoming\.csv/);
  assert.match(help.stdout, /export > \.\/stock\.csv/);
});

test("invalid UTF-8 cannot silently replace names or SKUs during import", t => {
  const { directory, file } = fixture(t);
  const source = join(directory, "invalid-encoding.csv");
  save(file, { nextId: 2, items: [{ id: 1, sku: "KEEP", name: "Original", quantity: 8 }] });
  const before = readFileSync(file, "utf8");
  for (const prefix of ["NEW,Bad", "Bad"]) {
    writeFileSync(source, Buffer.concat([
      Buffer.from(`sku,name,quantity\nKEEP,Changed,0\n${prefix}`),
      Buffer.from([0xff]),
      Buffer.from(prefix === "Bad" ? ",Bad SKU,1\n" : ",1\n"),
    ]));
    for (const flags of [[], ["--dry-run"]]) {
      const result = run(["--file", file, "import", source, ...flags]);
      assert.equal(result.code, 1);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /Invalid CSV file .*input must be valid UTF-8/);
      assert.equal(readFileSync(file, "utf8"), before);
    }
  }
});

test("import respects double dash for filenames that look like flags", t => {
  const { directory, file } = fixture(t);
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const options = { cwd: directory, env: { ...process.env, HOME: directory }, encoding: "utf8" as const };
  for (const name of ["--dry-run", "--file"]) writeFileSync(join(directory, name), "name,quantity\nLiteral,0");
  for (const args of [["import", "--", "--dry-run"], ["--", "import", "--dry-run"], ["import", "--", "--file"]]) {
    save(file, { nextId: 1, items: [] });
    const result = spawnSync(process.execPath, [cli, "--file", file, ...args], options);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "Imported 1 items.");
    assert.deepEqual(load(file), { nextId: 2, items: [{ id: 1, name: "Literal", quantity: 0 }] });
  }
  const before = readFileSync(file, "utf8");
  const preview = spawnSync(process.execPath, [cli, "--file", file, "import", "--dry-run", "--", "--dry-run"], options);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /Dry run: 1 added/);
  assert.equal(readFileSync(file, "utf8"), before);
});

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { load, save } from "../src/store.ts";
import { fixture } from "./helpers.ts";

const original = { nextId: 2, items: [{ id: 1, name: "Bolts", quantity: 5 }] };
const replacement = { nextId: 2, items: [{ id: 1, name: "Bolts", quantity: 8 }] };

test("atomic replacement preserves existing permission bits and open readers see the old complete file", t => {
  const { directory, file } = fixture(t);
  save(file, original);
  fs.chmodSync(file, 0o640);
  const reader = fs.openSync(file, "r");
  t.after(() => fs.closeSync(reader));
  const oldInode = fs.fstatSync(reader).ino;
  save(file, replacement);
  assert.deepEqual(JSON.parse(fs.readFileSync(reader, "utf8")), original);
  assert.deepEqual(load(file), replacement);
  assert.notEqual(fs.statSync(file).ino, oldInode);
  assert.equal(fs.statSync(file).mode & 0o777, 0o640);
  assert.deepEqual(fs.readdirSync(directory), ["inventory.json"]);
});

test("new stores are private and flush file contents before rename and new directory entries afterward", t => {
  const { directory } = fixture(t);
  const file = join(directory, "first", "second", "stock.json");
  const events: string[] = [];
  const directoryInodes: number[] = [];
  const realSync = fs.fsyncSync;
  const realRename = fs.renameSync;
  const syncing = t.mock.method(fs, "fsyncSync", (fd: number) => {
    const stat = fs.fstatSync(fd);
    events.push(stat.isDirectory() ? "directory" : "file");
    if (stat.isDirectory()) directoryInodes.push(stat.ino);
    realSync(fd);
  });
  const renaming = t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
    assert.equal(dirname(String(from)), dirname(file));
    assert.equal(to, file);
    assert.deepEqual(events, ["file"]);
    events.push("rename");
    realRename(from, to);
  });
  syncBuiltinESMExports();
  t.after(() => { syncing.mock.restore(); renaming.mock.restore(); syncBuiltinESMExports(); });
  save(file, original);
  assert.deepEqual(events, ["file", "rename", "directory", "directory", "directory"]);
  assert.deepEqual(directoryInodes, [dirname(file), join(directory, "first"), directory].map(path => fs.statSync(path).ino));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(load(file), original);
});

test("a parent that is a file produces a contextual filesystem error without changing it", t => {
  const { directory } = fixture(t);
  const parent = join(directory, "not-a-directory");
  fs.writeFileSync(parent, "keep");
  assert.throws(() => save(join(parent, "stock.json"), original), error => {
    const failure = error as NodeJS.ErrnoException;
    assert.equal(failure.code, "ENOTDIR");
    assert.match(failure.message, /Could not save inventory .*not-a-directory.*Inventory was not replaced/);
    return true;
  });
  assert.equal(fs.readFileSync(parent, "utf8"), "keep");
});

test("directory destinations are rejected without disturbing their contents", t => {
  const { file } = fixture(t);
  fs.mkdirSync(file);
  fs.writeFileSync(join(file, "keep.txt"), "keep");
  assert.throws(() => save(file, original), error => {
    assert.equal((error as NodeJS.ErrnoException).code, "EISDIR");
    assert.match((error as Error).message, /destination is not a regular file/);
    return true;
  });
  assert.equal(fs.readFileSync(join(file, "keep.txt"), "utf8"), "keep");
});

test("save rejects symbolic links and dangling links without replacing them or their targets", t => {
  const { directory, file } = fixture(t);
  save(file, original);
  for (const target of [file, join(directory, "missing.json")]) {
    const alias = join(directory, target === file ? "alias.json" : "dangling.json");
    fs.symlinkSync(target, alias);
    assert.throws(() => save(alias, replacement), /ELOOP: refusing to replace a symbolic link; use the real data-file path/);
    assert.ok(fs.lstatSync(alias).isSymbolicLink());
    assert.equal(fs.readlinkSync(alias), target);
  }
  assert.deepEqual(load(file), original);
  assert.equal(fs.existsSync(join(directory, "missing.json")), false);
});

test("serialization failures occur before creating directories or temporary files", t => {
  const { directory } = fixture(t);
  const file = join(directory, "missing", "stock.json");
  const data = { nextId: 1, items: [], circular: undefined as unknown };
  data.circular = data;
  assert.throws(() => save(file, data), /while validating and serializing data: .*circular/is);
  assert.deepEqual(fs.readdirSync(directory), []);
});

test("exclusive temporary creation never overwrites or cleans up a pre-existing colliding file", t => {
  const { directory, file } = fixture(t);
  save(file, original);
  const uuid = "00000000-0000-4000-8000-000000000000";
  const collision = join(directory, `.inventory-${uuid}.tmp`);
  fs.writeFileSync(collision, "belongs to another writer");
  const random = t.mock.method(crypto, "randomUUID", () => uuid);
  syncBuiltinESMExports();
  t.after(() => { random.mock.restore(); syncBuiltinESMExports(); });
  assert.throws(() => save(file, replacement), error => {
    assert.equal((error as NodeJS.ErrnoException).code, "EEXIST");
    assert.match((error as Error).message, /while creating a temporary file/);
    return true;
  });
  assert.deepEqual(load(file), original);
  assert.equal(fs.readFileSync(collision, "utf8"), "belongs to another writer");
});

test("a temporary-file flush failure closes the descriptor and preserves the original inventory", t => {
  const { directory, file } = fixture(t);
  save(file, original);
  let descriptor: number | undefined;
  const syncing = t.mock.method(fs, "fsyncSync", (fd: number) => {
    descriptor = fd;
    throw Object.assign(new Error("EIO: simulated file flush failure"), { code: "EIO" });
  });
  syncBuiltinESMExports();
  t.after(() => { syncing.mock.restore(); syncBuiltinESMExports(); });
  assert.throws(() => save(file, replacement), /while flushing the temporary file: EIO: simulated file flush failure.*Inventory was not replaced/);
  assert.notEqual(descriptor, undefined);
  assert.throws(() => fs.fstatSync(descriptor!), { code: "EBADF" });
  assert.deepEqual(load(file), original);
  assert.deepEqual(fs.readdirSync(directory), ["inventory.json"]);
});

test("a close failure before rename preserves the inventory and is not retried", t => {
  const { directory, file } = fixture(t);
  save(file, original);
  const realClose = fs.closeSync;
  const closing = t.mock.method(fs, "closeSync", (fd: number) => {
    realClose(fd);
    throw Object.assign(new Error("EIO: simulated close failure"), { code: "EIO" });
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => save(file, replacement), /while closing the temporary file: EIO: simulated close failure.*Inventory was not replaced/);
    assert.equal(closing.mock.callCount(), 1);
  } finally {
    closing.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(load(file), original);
  assert.deepEqual(fs.readdirSync(directory), ["inventory.json"]);
});

test("post-replacement directory flush failure clearly reports that the new inventory is already present", t => {
  const { directory, file } = fixture(t);
  save(file, original);
  const realSync = fs.fsyncSync;
  const syncing = t.mock.method(fs, "fsyncSync", (fd: number) => {
    if (fs.fstatSync(fd).isDirectory()) throw Object.assign(new Error("EIO: simulated directory flush failure"), { code: "EIO" });
    realSync(fd);
  });
  syncBuiltinESMExports();
  t.after(() => { syncing.mock.restore(); syncBuiltinESMExports(); });
  const result = run(["--file", file, "adjust", "1", "+3"]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /while flushing directory .*EIO: simulated directory flush failure/);
  assert.match(result.stderr, /Replacement completed, but durability could not be confirmed; inspect the file before retrying/);
  assert.doesNotMatch(result.stderr, /Inventory was not replaced/);
  assert.deepEqual(load(file), replacement);
  assert.deepEqual(fs.readdirSync(directory), ["inventory.json"]);
});

test("cleanup failures retain the original cause and report the leftover temporary path", t => {
  const { directory, file } = fixture(t);
  save(file, original);
  const realRemove = fs.rmSync;
  const syncing = t.mock.method(fs, "fsyncSync", () => {
    throw Object.assign(new Error("EIO: primary flush failure"), { code: "EIO" });
  });
  const removing = t.mock.method(fs, "rmSync", (path: fs.PathLike, options?: fs.RmOptions) => {
    if (String(path).endsWith(".tmp")) throw Object.assign(new Error("EACCES: cleanup failure"), { code: "EACCES" });
    realRemove(path, options);
  });
  syncBuiltinESMExports();
  t.after(() => { syncing.mock.restore(); removing.mock.restore(); syncBuiltinESMExports(); });
  assert.throws(() => save(file, replacement), error => {
    const failure = error as NodeJS.ErrnoException;
    assert.equal(failure.code, "EIO");
    assert.match(failure.message, /primary flush failure/);
    assert.match(failure.message, /Cleanup also failed: removing .*\.tmp.*EACCES: cleanup failure/);
    return true;
  });
  assert.deepEqual(load(file), original);
  const leftovers = fs.readdirSync(directory).filter(name => name.endsWith(".tmp"));
  assert.equal(leftovers.length, 1);
  realRemove(join(directory, leftovers[0]));
});

test("filesystem read errors include the inventory path and preserve the error code", t => {
  const { directory } = fixture(t);
  assert.throws(() => load(directory), error => {
    assert.equal((error as NodeJS.ErrnoException).code, "EISDIR");
    assert.match((error as Error).message, /Could not read inventory/);
    assert.ok((error as Error).message.includes(directory));
    return true;
  });
});

test("a process killed before rename leaves the original complete and a later save ignores its orphaned temporary file", t => {
  const { directory, file } = fixture(t);
  save(file, original);
  const script = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const { save } = await import(process.argv[1]);
    fs.renameSync = () => { process.kill(process.pid, "SIGKILL"); };
    syncBuiltinESMExports();
    save(process.argv[2], JSON.parse(process.argv[3]));
  `;
  const killed = spawnSync(process.execPath, ["--input-type=module", "-e", script,
    new URL("../src/store.ts", import.meta.url).href, file, JSON.stringify(replacement)], {
    cwd: directory, env: { ...process.env, HOME: directory }, encoding: "utf8",
  });
  assert.equal(killed.signal, "SIGKILL", killed.stderr);
  assert.deepEqual(load(file), original);
  const leftovers = fs.readdirSync(directory).filter(name => name.endsWith(".tmp"));
  assert.equal(leftovers.length, 1);
  const orphan = join(directory, leftovers[0]);
  const orphanBytes = fs.readFileSync(orphan, "utf8");
  assert.deepEqual(JSON.parse(orphanBytes), replacement);
  save(file, replacement);
  assert.deepEqual(load(file), replacement);
  assert.equal(fs.readFileSync(orphan, "utf8"), orphanBytes);
});

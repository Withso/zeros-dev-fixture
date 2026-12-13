import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";

let dir: string;
let out: string[];
let err: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r8-semver-bump-"));
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const bumpCmd = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(rel: string, pkg: unknown) {
  const abs = join(dir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, JSON.stringify(pkg, null, 2));
}

async function readPkg(rel: string) {
  return JSON.parse(await readFile(join(dir, rel), "utf8")) as { version?: string; [key: string]: unknown };
}

test("bump rewrites package versions and leaves dependencies alone", async () => {
  await writePkg("package.json", {
    name: "app",
    version: "1.2.3",
    dependencies: { "left-pad": "1.2.3" },
  });
  await writePkg("packages/web/package.json", {
    name: "web",
    version: "v0.4.1-rc.1",
    dependencies: { app: "1.2.3" },
  });
  await writePkg("packages/meta/package.json", { name: "meta" });
  await writePkg("node_modules/left-pad/package.json", { name: "left-pad", version: "9.9.9" });
  await writePkg(".git/package.json", { name: "git", version: "9.9.9" });

  assert.equal(await bumpCmd("bump", dir, "patch"), 0);
  assert.deepEqual(out, [
    "package.json: 1.2.3 -> 1.2.4",
    "packages/web/package.json: v0.4.1-rc.1 -> 0.4.1",
  ]);
  assert.deepEqual(await readPkg("package.json"), {
    name: "app",
    version: "1.2.4",
    dependencies: { "left-pad": "1.2.3" },
  });
  assert.equal((await readPkg("packages/web/package.json")).version, "0.4.1");
  assert.equal((await readPkg("packages/meta/package.json")).version, undefined);
  assert.equal((await readPkg("node_modules/left-pad/package.json")).version, "9.9.9");
  assert.equal((await readPkg(".git/package.json")).version, "9.9.9");

  out = [];
  assert.equal(await bumpCmd("bump", dir, "minor"), 0);
  assert.deepEqual(out, [
    "package.json: 1.2.4 -> 1.3.0",
    "packages/web/package.json: 0.4.1 -> 0.5.0",
  ]);

  out = [];
  assert.equal(await bumpCmd("bump", dir, "major"), 0);
  assert.deepEqual(out, [
    "package.json: 1.3.0 -> 2.0.0",
    "packages/web/package.json: 0.5.0 -> 1.0.0",
  ]);
});

test("prerelease bumps accept an identifier and promote an existing one", async () => {
  await writePkg("package.json", { name: "app", version: "1.2.3+sha.1" });
  await writePkg("packages/lib/package.json", { name: "lib", version: "1.4.0-beta.1" });

  assert.equal(await bumpCmd("bump", "--preid", "rc", dir, "prerelease"), 0);
  assert.deepEqual(out, [
    "package.json: 1.2.3+sha.1 -> 1.2.4-rc.0",
    "packages/lib/package.json: 1.4.0-beta.1 -> 1.4.0-rc.0",
  ]);
  assert.equal((await readPkg("package.json")).version, "1.2.4-rc.0");
  assert.equal((await readPkg("packages/lib/package.json")).version, "1.4.0-rc.0");

  out = [];
  assert.equal(await bumpCmd("bump", dir, "prerelease", "--preid=rc"), 0);
  assert.deepEqual(out, [
    "package.json: 1.2.4-rc.0 -> 1.2.4-rc.1",
    "packages/lib/package.json: 1.4.0-rc.0 -> 1.4.0-rc.1",
  ]);
});

test("--dry-run prints rewrites and does not write", async () => {
  await writePkg("package.json", { name: "app", version: "1.2.3", private: true });
  const before = await readFile(join(dir, "package.json"), "utf8");
  assert.equal(await bumpCmd("bump", dir, "--dry-run", "minor"), 0);
  assert.deepEqual(out, ["package.json: 1.2.3 -> 1.3.0 (dry run)"]);
  assert.equal(await readFile(join(dir, "package.json"), "utf8"), before);

  out = [];
  assert.equal(await bumpCmd("bump", "--dry-run", dir, "minor"), 0);
  assert.equal(await readFile(join(dir, "package.json"), "utf8"), before);
  assert.equal((await readPkg("package.json")).version, "1.2.3");
});

test("a directory with no versions reports that nothing changed", async () => {
  await writePkg("package.json", { name: "meta" });
  assert.equal(await bumpCmd("bump", "--dry-run", dir, "patch"), 0);
  assert.deepEqual(out, ["No package versions to bump."]);
  assert.equal((await readPkg("package.json")).version, undefined);
});

test("an invalid version writes nothing", async () => {
  await writePkg("a/package.json", { name: "ok", version: "1.0.0" });
  await writePkg("b/package.json", { name: "bad", version: "1.2" });
  assert.equal(await bumpCmd("bump", dir, "major"), 2);
  assert.match(err[0], /invalid version in b\/package\.json: 1\.2/);
  assert.equal((await readPkg("a/package.json")).version, "1.0.0");
  assert.equal((await readPkg("b/package.json")).version, "1.2");
  assert.deepEqual(out, []);
});

test("malformed package.json and a missing directory fail", async () => {
  await writePkg("ok/package.json", { version: "1.0.0" });
  await writeFile(join(dir, "package.json"), "{");
  assert.equal(await bumpCmd("bump", dir, "patch"), 2);
  assert.match(err[0], /invalid JSON in package\.json/);
  assert.equal((await readPkg("ok/package.json")).version, "1.0.0");

  err = [];
  assert.equal(await bumpCmd("bump", join(dir, "missing"), "patch"), 2);
  assert.match(err[0], /not a directory/);
});

test("bump rejects a bad release, a misplaced preid, and a missing identifier", async () => {
  await writePkg("package.json", { version: "1.2.3" });
  const before = await readFile(join(dir, "package.json"), "utf8");

  assert.equal(await bumpCmd("bump", dir, "build"), 2);
  assert.match(err[0], /invalid release build/);

  err = [];
  assert.equal(await bumpCmd("bump", "--preid", "beta", dir, "patch"), 2);
  assert.match(err[0], /--preid is only valid for prerelease/);

  err = [];
  assert.equal(await bumpCmd("bump", dir, "prerelease", "--preid"), 2);
  assert.match(err[0], /--preid requires an identifier/);

  err = [];
  assert.equal(await bumpCmd("bump", "--preid", "01", dir, "prerelease"), 2);
  assert.match(err[0], /invalid prerelease identifier/);

  err = [];
  assert.equal(await bumpCmd("bump", dir), 2);
  assert.match(err[0], /expected <dir> <major\|minor\|patch\|prerelease>/);
  assert.equal(await readFile(join(dir, "package.json"), "utf8"), before);
});

test("runs bump as a script", async () => {
  await writePkg("package.json", { name: "app", version: "1.2.3" });
  const cli = join(import.meta.dirname, "../src/cli.ts");
  const exec = promisify(execFile);
  const { stdout } = await exec(process.execPath, [cli, "bump", "--dry-run", dir, "major"], { encoding: "utf8" });
  assert.match(stdout, /package\.json: 1\.2\.3 -> 2\.0\.0 \(dry run\)/);
  assert.equal((await readPkg("package.json")).version, "1.2.3");

  await exec(process.execPath, [cli, "bump", dir, "major"], { encoding: "utf8" });
  assert.equal((await readPkg("package.json")).version, "2.0.0");
  assert.equal((await readPkg("package.json")).name, "app");
});

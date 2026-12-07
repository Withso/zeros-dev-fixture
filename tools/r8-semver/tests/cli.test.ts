import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";

let dir: string;
let out: string[];
let err: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r8-semver-"));
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const check = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(rel: string, pkg: unknown) {
  const abs = join(dir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, JSON.stringify(pkg, null, 2));
}

test("reports exact versions outside the range and skips the ones inside", async () => {
  await writePkg("package.json", {
    dependencies: {
      "left-pad": "1.1.0",
      lodash: "1.2.3",
      marked: "2.0.0",
      ms: "1.2.3+build.7",
    },
  });
  assert.equal(await check("check", dir, "^1.2"), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] left-pad: 1.1.0 does not satisfy ^1.2",
    "package.json [dependencies] marked: 2.0.0 does not satisfy ^1.2",
  ]);
  assert.deepEqual(err, []);
});

test("reports ranges that can resolve outside the policy", async () => {
  await writePkg("package.json", {
    dependencies: {
      contained: "^1.4.0",
      equivalent: ">=1.2.3 <2.0.0",
      tilde: "~1.2.3",
      tooWide: "^1.0.0",
      opensUp: ">=1.2.3",
    },
  });
  assert.equal(await check("check", dir, "^1.2"), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] opensUp: >=1.2.3 does not satisfy ^1.2",
    "package.json [dependencies] tooWide: ^1.0.0 does not satisfy ^1.2",
  ]);

  out = [];
  await writePkg("package.json", { dependencies: { wideCaret: "^1.2.3" } });
  assert.equal(await check("check", dir, "~1.2.3"), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] wideCaret: ^1.2.3 does not satisfy ~1.2.3",
  ]);
});

test("reports git, file, and tag specs as not semver ranges", async () => {
  await writePkg("package.json", {
    dependencies: {
      alsoBad: "9.0.0",
      local: "file:../local",
      remote: "git+https://example.com/pkg.git",
      tag: "latest",
      linked: "workspace:*",
    },
  });
  assert.equal(await check("check", dir, "^1.2"), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] alsoBad: 9.0.0 does not satisfy ^1.2",
    "package.json [dependencies] linked: workspace:* is not a semver range",
    "package.json [dependencies] local: file:../local is not a semver range",
    "package.json [dependencies] remote: git+https://example.com/pkg.git is not a semver range",
    "package.json [dependencies] tag: latest is not a semver range",
  ]);
});

test("scans nested manifests and every dependency field", async () => {
  await writePkg("package.json", {
    dependencies: { lodash: "1.2.3" },
  });
  await writePkg("packages/web/package.json", {
    dependencies: { "@scope/pkg": "2.0.0", ok: "1.8.0" },
    devDependencies: { typescript: "4.9.5", eslint: "1.2.0" },
    optionalDependencies: { fsevents: "1.0.0" },
    peerDependencies: { react: "16.14.0" },
  });
  await writePkg("packages/api/package.json", {
    devDependencies: { tsx: "1.2.1" },
  });
  assert.equal(await check("check", dir, "^1.2"), 1);
  assert.deepEqual(out, [
    "packages/web/package.json [dependencies] @scope/pkg: 2.0.0 does not satisfy ^1.2",
    "packages/web/package.json [devDependencies] typescript: 4.9.5 does not satisfy ^1.2",
    "packages/web/package.json [optionalDependencies] fsevents: 1.0.0 does not satisfy ^1.2",
    "packages/web/package.json [peerDependencies] react: 16.14.0 does not satisfy ^1.2",
  ]);
});

test("skips node_modules and .git", async () => {
  await writePkg("package.json", { dependencies: { lodash: "1.2.3" } });
  await writePkg("node_modules/left-pad/package.json", {
    dependencies: { bad: "0.0.1" },
  });
  await writePkg("packages/web/node_modules/legacy/package.json", {
    dependencies: { bad: "0.0.1" },
  });
  await writePkg(".git/package.json", { dependencies: { bad: "0.0.1" } });
  assert.equal(await check("check", dir, "^1.2"), 0);
  assert.deepEqual(out, ["No dependencies violate ^1.2."]);
});

test("a prerelease violates a release range and build metadata does not", async () => {
  await writePkg("package.json", {
    dependencies: { beta: "1.2.3-beta.1", built: "1.4.0+sha.1" },
  });
  assert.equal(await check("check", dir, "^1.2.3"), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] beta: 1.2.3-beta.1 does not satisfy ^1.2.3",
  ]);
});

test("prints help and rejects bad invocation", async () => {
  assert.equal(await check(), 0);
  assert.match(out[0], /Usage: r8-semver check <dir> <range>/);
  out = [];
  assert.equal(await check("--help"), 0);
  assert.match(out[0], /skipping node_modules/);

  out = [];
  err = [];
  assert.equal(await check("check", dir), 2);
  assert.match(err[0], /check: expected <dir> <range>/);
  assert.deepEqual(out, []);

  err = [];
  assert.equal(await check("frobnicate"), 2);
  assert.match(err[0], /Unknown command: frobnicate[\s\S]*Usage:/);
});

test("a missing directory or an invalid range fails before reporting", async () => {
  assert.equal(await check("check", join(dir, "missing"), "^1.2"), 2);
  assert.match(err[0], /not a directory/);

  err = [];
  await writeFile(join(dir, "package.json"), "{}\n");
  assert.equal(await check("check", join(dir, "package.json"), "^1.2"), 2);
  assert.match(err[0], /not a directory/);

  err = [];
  assert.equal(await check("check", dir, "1.2.3 ||"), 2);
  assert.match(err[0], /invalid range/);
  assert.deepEqual(out, []);
});

test("malformed package.json fails the scan", async () => {
  await writeFile(join(dir, "package.json"), "{");
  assert.equal(await check("check", dir, "^1.2"), 2);
  assert.match(err[0], /invalid JSON in package\.json/);

  err = [];
  await writeFile(join(dir, "package.json"), "[]\n");
  assert.equal(await check("check", dir, "^1.2"), 2);
  assert.match(err[0], /expected an object in package\.json/);

  err = [];
  await writePkg("packages/bad/package.json", []);
  await writePkg("package.json", { dependencies: { lodash: "1.2.3" } });
  assert.equal(await check("check", dir, "^1.2"), 2);
  assert.match(err[0], /expected an object in packages\/bad\/package\.json/);
});

test("an empty tree reports that nothing violates the range", async () => {
  await writePkg("packages/web/package.json", {
    name: "web",
    dependencies: {},
    devDependencies: { typescript: "^5.0.0" },
  });
  assert.equal(await check("check", dir, "^5.0.0"), 0);
  assert.deepEqual(out, ["No dependencies violate ^5.0.0."]);
});

test("runs as a script and returns the violation status", async () => {
  await writePkg("package.json", {
    dependencies: { bad: "2.0.0", good: "1.2.3" },
  });
  const cli = join(import.meta.dirname, "../src/cli.ts");
  const exec = promisify(execFile);
  await assert.rejects(
    exec(process.execPath, [cli, "check", dir, "^1.2.0"], { encoding: "utf8" }),
    (error: { code?: number | string; stdout?: string }) => {
      assert.equal(error.code, 1);
      assert.match(error.stdout ?? "", /package\.json \[dependencies\] bad: 2\.0\.0 does not satisfy \^1\.2\.0/);
      assert.doesNotMatch(error.stdout ?? "", /good/);
      return true;
    },
  );

  out = [];
  const { stdout } = await exec(process.execPath, [cli, "check", dir, ">=1.0.0"], { encoding: "utf8" });
  assert.match(stdout, /No dependencies violate >=1\.0\.0\./);
});

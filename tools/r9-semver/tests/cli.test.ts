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
  dir = await mkdtemp(join(tmpdir(), "r9-semver-"));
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
      scoped: "v1.8.0",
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
  await writePkg("package.json", { version: "0.0.1", dependencies: { lodash: "1.2.3" } });
  await writePkg("node_modules/left-pad/package.json", {
    dependencies: { bad: "0.0.1" },
  });
  await writePkg("packages/web/node_modules/legacy/package.json", {
    dependencies: { bad: "0.0.1" },
  });
  await writePkg(".git/package.json", { dependencies: { bad: "0.0.1" } });
  await writeFile(join(dir, "notes.json"), JSON.stringify({ dependencies: { bad: "0.0.1" } }));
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
  assert.match(out[0], /Usage: r9-semver check \[--json\] \[--format table\|markdown\] <dir> <range>/);
  out = [];
  assert.equal(await check("--help"), 0);
  assert.match(out[0], /skipping node_modules/);
  out = [];
  assert.equal(await check("-h"), 0);
  assert.match(out[0], /Exit status is 0/);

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
  assert.deepEqual(out, []);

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
  assert.deepEqual(out, []);

  err = [];
  await writeFile(join(dir, "package.json"), "[]\n");
  assert.equal(await check("check", dir, "^1.2"), 2);
  assert.match(err[0], /expected an object in package\.json/);

  err = [];
  out = [];
  await writePkg("packages/bad/package.json", []);
  await writePkg("package.json", { dependencies: { lodash: "1.2.3" } });
  assert.equal(await check("check", dir, "^1.2"), 2);
  assert.match(err[0], /expected an object in packages\/bad\/package\.json/);
  assert.deepEqual(out, []);
});

test("an empty tree reports that nothing violates the range", async () => {
  assert.equal(await check("check", dir, "^5.0.0"), 0);
  assert.deepEqual(out, ["No dependencies violate ^5.0.0."]);

  out = [];
  await writePkg("packages/web/package.json", {
    name: "web",
    version: "0.0.1",
    dependencies: {},
    devDependencies: { typescript: "^5.0.0" },
  });
  assert.equal(await check("check", dir, "^5.0.0"), 0);
  assert.deepEqual(out, ["No dependencies violate ^5.0.0."]);
});

test("a hyphen policy reports versions outside 1.2.3 - 2.3.4", async () => {
  await writePkg("package.json", {
    dependencies: {
      hi: "2.3.4",
      lo: "1.2.2",
      mid: "2.0.0",
      partial: "1.2.3 - 2",
      past: "2.3.5",
      span: "1.5.0 - 2.0.0",
      wide: "1.0.0 - 2.0.0",
    },
  });
  assert.equal(await check("check", dir, "1.2.3 - 2.3.4"), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] lo: 1.2.2 does not satisfy 1.2.3 - 2.3.4",
    "package.json [dependencies] partial: 1.2.3 - 2 does not satisfy 1.2.3 - 2.3.4",
    "package.json [dependencies] past: 2.3.5 does not satisfy 1.2.3 - 2.3.4",
    "package.json [dependencies] wide: 1.0.0 - 2.0.0 does not satisfy 1.2.3 - 2.3.4",
  ]);
});

test("x-range and || policies accept only declarations inside them", async () => {
  await writePkg("package.json", {
    dependencies: {
      any: "*",
      next: "2.0.0",
      same: "1.x",
      star: "1.2.*",
      patch: "1.2.9",
    },
  });
  assert.equal(await check("check", dir, "1.x"), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] any: * does not satisfy 1.x",
    "package.json [dependencies] next: 2.0.0 does not satisfy 1.x",
  ]);

  out = [];
  await writePkg("package.json", {
    dependencies: {
      both: "1.4.0 || 3.2.0",
      mixed: "1.4.0 || 2.0.0",
      one: "1.4.0",
      other: "3.1.0",
      outside: "2.0.0",
    },
  });
  assert.equal(await check("check", dir, "^1.2 || ^3.0"), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] mixed: 1.4.0 || 2.0.0 does not satisfy ^1.2 || ^3.0",
    "package.json [dependencies] outside: 2.0.0 does not satisfy ^1.2 || ^3.0",
  ]);
});

test("--json prints one report for violations and for a clean tree", async () => {
  await writePkg("package.json", {
    dependencies: { local: "file:../local", marked: "2.0.0", ok: "1.2.4" },
  });
  for (const argv of [
    ["check", "--json", dir, "1.2.*"],
    ["check", dir, "--json", "1.2.*"],
    ["check", dir, "1.2.*", "--json"],
  ]) {
    out = [];
    err = [];
    assert.equal(await check(...argv), 1);
    assert.deepEqual(err, []);
    assert.deepEqual(JSON.parse(out[0]), {
      range: "1.2.*",
      ok: false,
      violations: [
        { file: "package.json", field: "dependencies", name: "local", spec: "file:../local", reason: "not-semver" },
        { file: "package.json", field: "dependencies", name: "marked", spec: "2.0.0", reason: "outside" },
      ],
    });
  }

  out = [];
  await writePkg("package.json", { dependencies: { ok: "1.2.3 - 1.2.9" } });
  assert.equal(await check("check", "--json", dir, "1.2.*"), 0);
  assert.deepEqual(JSON.parse(out[0]), { range: "1.2.*", ok: true, violations: [] });
});

test("--json reports usage and range failures as JSON", async () => {
  assert.equal(await check("check", "--json", dir), 2);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "check: expected <dir> <range>" });
  assert.deepEqual(err, []);

  out = [];
  assert.equal(await check("check", "--json", "--nope"), 2);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "check: unknown option --nope" });

  out = [];
  err = [];
  assert.equal(await check("check", dir, "^1.2", "--yaml"), 2);
  assert.match(err[0], /unknown option --yaml/);
  assert.deepEqual(out, []);

  out = [];
  err = [];
  assert.equal(await check("check", "--json", dir, "1.2.3 -"), 2);
  assert.deepEqual(err, []);
  const body = JSON.parse(out[0]) as { ok: boolean; range: string; error: string };
  assert.equal(body.ok, false);
  assert.equal(body.range, "1.2.3 -");
  assert.match(body.error, /invalid range/);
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

  const { stdout } = await exec(process.execPath, [cli, "check", dir, ">=1.0.0"], { encoding: "utf8" });
  assert.match(stdout, /No dependencies violate >=1\.0\.0\./);
});

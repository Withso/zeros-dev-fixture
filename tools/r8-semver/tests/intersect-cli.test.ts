import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";

let dir: string;
let out: string[];
let err: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r8-semver-intersect-"));
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const cli = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(pkg: unknown) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "package.json"), JSON.stringify(pkg, null, 2));
}

test("intersect prints the overlapping range", async () => {
  assert.equal(await cli("intersect", "^1.2", "~1.5.1"), 0);
  assert.deepEqual(out, ["overlap: >=1.5.1 <1.6.0-0"]);
  assert.deepEqual(err, []);

  out = [];
  assert.equal(await cli("intersect", "1.2.3 - 2.3.4", "^2.0.0"), 0);
  assert.deepEqual(out, ["overlap: >=2.0.0 <=2.3.4"]);

  out = [];
  assert.equal(await cli("intersect", "1.x || 2.x", ">=1.5.0 <2.1.0"), 0);
  assert.deepEqual(out, ["overlap: >=1.5.0 <2.0.0-0 || >=2.0.0 <2.1.0"]);
});

test("intersect reports ranges that do not overlap", async () => {
  assert.equal(await cli("intersect", "^1.0.0", "^2.0.0"), 1);
  assert.deepEqual(out, ["no overlap"]);
  assert.deepEqual(err, []);

  out = [];
  assert.equal(await cli("intersect", "1.2.3", "^2.0.0"), 1);
  assert.deepEqual(out, ["no overlap"]);
});

test("intersect rejects missing or invalid ranges", async () => {
  assert.equal(await cli("intersect", "^1.2"), 2);
  assert.match(err[0], /intersect: expected <range> <range>/);

  err = [];
  out = [];
  assert.equal(await cli("intersect", "^1.2", "latest"), 2);
  assert.match(err[0], /invalid range/);
  assert.deepEqual(out, []);
});

test("--min-version tightens the check policy to that floor", async () => {
  await writePkg({
    dependencies: {
      exact: "1.4.0",
      low: "^1.2.0",
      ok: "~1.5.2",
    },
  });
  assert.equal(await cli("check", dir, "^1.0.0"), 0);
  assert.deepEqual(out, ["No dependencies violate ^1.0.0."]);

  out = [];
  assert.equal(await cli("check", "--min-version", "1.5.0", dir, "^1.0.0"), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] exact: 1.4.0 does not satisfy >=1.5.0 <2.0.0-0",
    "package.json [dependencies] low: ^1.2.0 does not satisfy >=1.5.0 <2.0.0-0",
  ]);

  out = [];
  err = [];
  assert.equal(await cli("check", dir, "^1.0.0", "--min-version=1.5.0", "--json"), 1);
  assert.deepEqual(JSON.parse(out[0]), {
    range: ">=1.5.0 <2.0.0-0",
    ok: false,
    violations: [
      {
        file: "package.json",
        field: "dependencies",
        name: "exact",
        spec: "1.4.0",
        reason: "outside",
      },
      {
        file: "package.json",
        field: "dependencies",
        name: "low",
        spec: "^1.2.0",
        reason: "outside",
      },
    ],
  });
});

test("--min-version fails when it misses the policy or is not a version", async () => {
  await writePkg({ dependencies: { lodash: "^1.2.0" } });
  assert.equal(await cli("check", "--min-version", "2.0.0", dir, "^1.0.0"), 2);
  assert.match(err[0], /--min-version 2\.0\.0 does not overlap \^1\.0\.0/);
  assert.deepEqual(out, []);

  err = [];
  out = [];
  assert.equal(await cli("check", "--json", "--min-version", "2.0.0", dir, "^1.0.0"), 2);
  assert.deepEqual(err, []);
  const body = JSON.parse(out[0]) as { ok: boolean; error: string };
  assert.equal(body.ok, false);
  assert.match(body.error, /does not overlap/);

  out = [];
  assert.equal(await cli("check", "--min-version", "1.2", dir, "^1.0.0"), 2);
  assert.match(err.at(-1) ?? "", /invalid semver: 1\.2/);

  out = [];
  err = [];
  assert.equal(await cli("check", dir, "^1.0.0", "--min-version"), 2);
  assert.match(err[0], /--min-version requires a version/);
});

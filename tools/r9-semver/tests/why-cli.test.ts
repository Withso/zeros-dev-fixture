import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";

let dir: string;
let out: string[];
let err: string[];
let versionsFile: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r9-semver-why-"));
  versionsFile = join(dir, "versions.json");
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const why = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(rel: string, pkg: unknown) {
  const abs = join(dir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, `${JSON.stringify(pkg, null, 2)}\n`);
}

async function writeVersions(catalog: Record<string, string[]>) {
  await writeFile(versionsFile, `${JSON.stringify(catalog, null, 2)}\n`);
}

test("explains which manifests, ranges, and versions agree", async () => {
  await writeVersions({
    lodash: ["1.5.5", "v1.5.2", "1.5.0", "1.5.1", "1.5.4", "1.5.3-rc.1", "1.6.0", "1.5.2+build"],
  });
  await writePkg("package.json", {
    dependencies: { lodash: " ^1.2 ", other: "^1.0.0" },
  });
  await writePkg("packages/api/package.json", {
    devDependencies: { lodash: "~1.5.1" },
  });
  await writePkg("packages/web/package.json", {
    peerDependencies: { lodash: ">=1.5.2 <1.5.5" },
  });
  await writePkg("node_modules/lodash/package.json", {
    dependencies: { lodash: "0.1.0" },
  });

  assert.equal(await why("why", dir, "lodash", versionsFile), 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    "lodash",
    "  package.json [dependencies] ^1.2",
    "  packages/api/package.json [devDependencies] ~1.5.1",
    "  packages/web/package.json [peerDependencies] >=1.5.2 <1.5.5",
    "ranges: ^1.2, ~1.5.1, >=1.5.2 <1.5.5",
    "intersection: >=1.5.2 <1.5.5",
    "available: 1.5.0, 1.5.1, 1.5.2, 1.5.2+build, 1.5.3-rc.1, 1.5.4, 1.5.5, 1.6.0",
    "satisfies all: 1.5.2, 1.5.2+build, 1.5.4",
  ]);
});

test("--json reports the same explanation", async () => {
  await writeVersions({ lodash: ["1.4.0", "1.5.1", "1.5.9", "2.0.0"] });
  await writePkg("package.json", { dependencies: { lodash: "^1.2" } });
  await writePkg("packages/web/package.json", { dependencies: { lodash: "~1.5.1" } });
  for (const argv of [
    ["why", "--json", dir, "lodash", versionsFile],
    ["why", dir, "--json", "lodash", versionsFile],
    ["why", dir, "lodash", versionsFile, "--json"],
  ]) {
    out = [];
    err = [];
    assert.equal(await why(...argv), 0);
    assert.deepEqual(err, []);
    assert.deepEqual(JSON.parse(out[0]), {
      ok: true,
      name: "lodash",
      declarations: [
        { file: "package.json", field: "dependencies", range: "^1.2" },
        { file: "packages/web/package.json", field: "dependencies", range: "~1.5.1" },
      ],
      ranges: ["^1.2", "~1.5.1"],
      intersection: ">=1.5.1 <1.6.0-0",
      available: ["1.4.0", "1.5.1", "1.5.9", "2.0.0"],
      satisfies: ["1.5.1", "1.5.9"],
    });
  }
});

test("a conflict or a missing catalog entry satisfies nothing", async () => {
  await writeVersions({ react: ["17.0.2", "18.2.0"], ghost: ["1.0.0"] });
  await writePkg("package.json", { dependencies: { react: "^17.0.2", local: "file:../local" } });
  await writePkg("packages/web/package.json", {
    peerDependencies: { react: "^18.0.0" },
    dependencies: { local: "^1.2.0" },
  });

  assert.equal(await why("why", dir, "react", versionsFile), 1);
  assert.deepEqual(out, [
    "react",
    "  package.json [dependencies] ^17.0.2",
    "  packages/web/package.json [peerDependencies] ^18.0.0",
    "ranges: ^17.0.2, ^18.0.0",
    "intersection: none",
    "available: 17.0.2, 18.2.0",
    "satisfies all: none",
  ]);

  out = [];
  assert.equal(await why("why", "--json", dir, "local", versionsFile), 1);
  assert.deepEqual(JSON.parse(out[0]), {
    ok: false,
    name: "local",
    declarations: [
      { file: "package.json", field: "dependencies", range: "file:../local" },
      { file: "packages/web/package.json", field: "dependencies", range: "^1.2.0" },
    ],
    ranges: ["file:../local", "^1.2.0"],
    intersection: null,
    available: [],
    satisfies: [],
  });
});

test("a name that is not declared is reported", async () => {
  await writeVersions({ lodash: ["1.2.3"] });
  await writePkg("package.json", { dependencies: { lodash: "^1.2.3" } });
  assert.equal(await why("why", dir, "left-pad", versionsFile), 1);
  assert.deepEqual(out, ["left-pad is not declared."]);

  out = [];
  assert.equal(await why("why", "--json", dir, "@scope/missing", versionsFile), 1);
  assert.deepEqual(JSON.parse(out[0]), {
    ok: false,
    name: "@scope/missing",
    declarations: [],
    ranges: [],
    intersection: null,
    available: [],
    satisfies: [],
    error: "@scope/missing is not declared",
  });
});

test("one repeated range lists the manifests and the versions it accepts", async () => {
  await writeVersions({ ms: ["2.0.0", "2.1.4", "2.2.0"] });
  await writePkg("package.json", { dependencies: { ms: "~2.1.3" } });
  await writePkg("packages/api/package.json", { devDependencies: { ms: "~2.1.3" } });
  assert.equal(await why("why", dir, "ms", versionsFile), 0);
  assert.deepEqual(out, [
    "ms",
    "  package.json [dependencies] ~2.1.3",
    "  packages/api/package.json [devDependencies] ~2.1.3",
    "ranges: ~2.1.3",
    "intersection: ~2.1.3",
    "available: 2.0.0, 2.1.4, 2.2.0",
    "satisfies all: 2.1.4",
  ]);
});

test("why fails on a bad directory, catalog, or package.json", async () => {
  await writePkg("package.json", { dependencies: { react: "^17.0.2" } });
  await writeVersions({ react: ["17.0.2"] });
  assert.equal(await why("why", join(dir, "missing"), "react", versionsFile), 2);
  assert.match(err[0], /not a directory/);
  assert.deepEqual(out, []);

  err = [];
  assert.equal(await why("why", dir, "react", join(dir, "missing.json")), 2);
  assert.match(err[0], /cannot read versions/);

  err = [];
  out = [];
  await writeFile(versionsFile, "{");
  assert.equal(await why("why", "--json", dir, "react", versionsFile), 2);
  assert.deepEqual(err, []);
  assert.equal(JSON.parse(out[0]).ok, false);
  assert.match(JSON.parse(out[0]).error, /invalid JSON/);

  err = [];
  out = [];
  await writeVersions({ react: ["17.0.2"] });
  await writeFile(join(dir, "package.json"), "{");
  assert.equal(await why("why", "--json", dir, "react", versionsFile), 2);
  assert.match(JSON.parse(out[0]).error, /invalid JSON in package\.json/);
});

test("why rejects bad arguments", async () => {
  assert.equal(await why("why", dir, "lodash"), 2);
  assert.match(err[0], /why: expected <dir> <name> <versions\.json>/);

  err = [];
  out = [];
  assert.equal(await why("why", "--json", "--nope"), 2);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "why: unknown option --nope" });
  assert.deepEqual(err, []);
});

test("help mentions the why command", async () => {
  assert.equal(await why(), 0);
  assert.match(out[0], /r9-semver why \[--json\] <dir> <name> <versions\.json>/);
  assert.match(out[0], /which manifests declare it/);
  assert.match(out[0], /satisfy every one of those ranges/);
});

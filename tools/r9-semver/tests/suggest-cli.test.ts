import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";

let dir: string;
let out: string[];
let err: string[];
let versionsFile: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r9-semver-suggest-"));
  versionsFile = join(dir, "versions.json");
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const suggest = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(rel: string, pkg: unknown) {
  const abs = join(dir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, `${JSON.stringify(pkg, null, 2)}\n`);
}

async function writeVersions(catalog: Record<string, string[]>) {
  await writeFile(versionsFile, `${JSON.stringify(catalog, null, 2)}\n`);
}

test("proposes the narrowest range and skips majors the declaration cannot select", async () => {
  await writeVersions({
    chalk: ["1.2.0", "1.8.0", "2.0.0"],
    "left-pad": ["1.1.0", "1.1.2"],
    local: ["1.4.0", "1.6.0"],
    lodash: ["1.2.3", "1.4.0", "2.0.0"],
    ms: ["2.1.3", "2.1.6", "3.0.0"],
    react: ["17.0.2", "17.0.5", "18.2.0"],
  });
  await writePkg("package.json", {
    dependencies: {
      chalk: "^1.2.0",
      "left-pad": "1.1.0",
      local: "file:../local",
      lodash: "~1.2.3",
    },
    devDependencies: { ms: "2.1.3" },
    peerDependencies: { react: "17.0.2" },
  });
  await writePkg("node_modules/left-pad/package.json", {
    dependencies: { left: "0.0.1" },
  });

  assert.equal(await suggest("suggest", dir, "*", versionsFile), 1);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    "package.json [dependencies] left-pad: 1.1.0 -> ~1.1.0",
    "package.json [dependencies] local: file:../local -> 1.6.0",
    "package.json [dependencies] lodash: ~1.2.3 -> ^1.2.3",
    "package.json [devDependencies] ms: 2.1.3 -> ~2.1.3",
    "package.json [peerDependencies] react: 17.0.2 -> ~17.0.2",
  ]);
});

test("--json reports violations and outdated dependencies", async () => {
  await writeVersions({
    lodash: ["1.2.0", "1.8.0", "2.0.0"],
    ms: ["1.2.9", "1.6.0"],
  });
  await writePkg("package.json", {
    dependencies: { lodash: "^1.0.0" },
    optionalDependencies: { ms: "~1.2.3" },
  });
  for (const argv of [
    ["suggest", "--json", dir, "^1.5.0", versionsFile],
    ["suggest", dir, "^1.5.0", "--json", versionsFile],
    ["suggest", dir, "^1.5.0", versionsFile, "--json"],
  ]) {
    out = [];
    err = [];
    assert.equal(await suggest(...argv), 1);
    assert.deepEqual(JSON.parse(out[0]), {
      ok: false,
      suggestions: [
        {
          file: "package.json",
          field: "dependencies",
          name: "lodash",
          from: "^1.0.0",
          to: "1.8.0",
          latest: "1.8.0",
          reason: "violation",
        },
        {
          file: "package.json",
          field: "optionalDependencies",
          name: "ms",
          from: "~1.2.3",
          to: "1.6.0",
          latest: "1.6.0",
          reason: "both",
        },
      ],
    });
  }
});

test("--write updates only the suggested entries", async () => {
  await writeVersions({
    lodash: ["1.2.3", "1.4.0", "2.0.0"],
    ok: ["1.2.0", "1.4.0"],
    "left-pad": ["1.1.0", "1.1.2"],
  });
  await writePkg("package.json", {
    name: "root",
    dependencies: { lodash: "~1.2.3", ok: "^1.2.0" },
  });
  await writePkg("packages/web/package.json", {
    dependencies: { "left-pad": "1.1.0" },
  });
  await writePkg("packages/api/package.json", {
    dependencies: { ok: "^1.2.0" },
  });
  const apiPath = join(dir, "packages/api/package.json");
  const before = await readFile(apiPath, "utf8");

  assert.equal(await suggest("suggest", "--write", dir, "*", versionsFile), 1);
  assert.deepEqual(out, [
    "package.json [dependencies] lodash: ~1.2.3 -> ^1.2.3",
    "packages/web/package.json [dependencies] left-pad: 1.1.0 -> ~1.1.0",
  ]);

  const root = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
    name: string;
    dependencies: Record<string, string>;
  };
  assert.equal(root.name, "root");
  assert.equal(root.dependencies.lodash, "^1.2.3");
  assert.equal(root.dependencies.ok, "^1.2.0");
  const web = JSON.parse(await readFile(join(dir, "packages/web/package.json"), "utf8")) as {
    dependencies: Record<string, string>;
  };
  assert.equal(web.dependencies["left-pad"], "~1.1.0");
  assert.equal(await readFile(apiPath, "utf8"), before);

  const rootBytes = await readFile(join(dir, "package.json"), "utf8");
  out = [];
  assert.equal(await suggest("suggest", dir, "*", versionsFile), 0);
  assert.deepEqual(out, ["No suggestions."]);
  assert.equal(await readFile(join(dir, "package.json"), "utf8"), rootBytes);
});

test("a clean tree reports that nothing needs a new range", async () => {
  await writeVersions({ lodash: ["1.2.0", "1.5.0", "2.0.0"] });
  await writePkg("package.json", { dependencies: { lodash: "^1.2.0" } });
  assert.equal(await suggest("suggest", dir, "^1.0.0", versionsFile), 0);
  assert.deepEqual(out, ["No suggestions."]);

  out = [];
  assert.equal(await suggest("suggest", "--json", dir, "^1.0.0", versionsFile), 0);
  assert.deepEqual(JSON.parse(out[0]), { ok: true, suggestions: [] });
});

test("suggest fails on a bad policy, catalog, directory, or package.json", async () => {
  await writePkg("package.json", { dependencies: { react: "^17.0.2" } });
  await writeVersions({ react: ["17.0.2", "17.0.5"] });
  assert.equal(await suggest("suggest", dir, "1.2.3 ||", versionsFile), 2);
  assert.match(err[0], /invalid range/);
  assert.deepEqual(out, []);

  err = [];
  assert.equal(await suggest("suggest", dir, "^1.0.0", join(dir, "missing.json")), 2);
  assert.match(err[0], /cannot read versions/);

  err = [];
  out = [];
  await writeFile(versionsFile, JSON.stringify({ react: ["17"] }));
  assert.equal(await suggest("suggest", "--json", dir, "^1.0.0", versionsFile), 2);
  assert.deepEqual(err, []);
  assert.equal(JSON.parse(out[0]).ok, false);
  assert.match(JSON.parse(out[0]).error, /invalid versions for react/);

  err = [];
  out = [];
  await writeVersions({ react: ["17.0.2", "17.0.5"] });
  assert.equal(await suggest("suggest", join(dir, "nope"), "^1.0.0", versionsFile), 2);
  assert.match(err[0], /not a directory/);

  err = [];
  out = [];
  await writeFile(join(dir, "package.json"), "{");
  assert.equal(await suggest("suggest", "--json", dir, "^1.0.0", versionsFile), 2);
  assert.deepEqual(err, []);
  assert.match(JSON.parse(out[0]).error, /invalid JSON in package\.json/);
});

test("suggest rejects bad arguments", async () => {
  assert.equal(await suggest("suggest", dir, "^1.0.0"), 2);
  assert.match(err[0], /expected <dir> <range> <versions\.json>/);

  err = [];
  out = [];
  assert.equal(await suggest("suggest", "--json", "--nope"), 2);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "suggest: unknown option --nope" });
  assert.deepEqual(err, []);
});

test("help mentions the suggest command", async () => {
  assert.equal(await suggest(), 0);
  assert.match(out[0], /r9-semver suggest \[--json\] \[--write\] \[--format table\|markdown\] <dir> <range> <versions\.json>/);
  assert.match(out[0], /narrowest/);
  assert.match(out[0], /higher major is not introduced/);
});

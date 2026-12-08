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
  dir = await mkdtemp(join(tmpdir(), "r9-semver-pin-"));
  versionsFile = join(dir, "versions.json");
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const pin = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(rel: string, pkg: unknown) {
  const abs = join(dir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, `${JSON.stringify(pkg, null, 2)}\n`);
}

async function writeVersions(catalog: Record<string, string[]>) {
  await writeFile(versionsFile, `${JSON.stringify(catalog, null, 2)}\n`);
}

test("--dry-run prints a unified diff and does not write", async () => {
  await writeVersions({
    lodash: ["1.2.3", "1.5.0", "1.5.1-rc.1", "2.0.0"],
  });
  await writePkg("package.json", { dependencies: { lodash: "^1.2.3" } });
  const before = await readFile(join(dir, "package.json"), "utf8");

  assert.equal(await pin("pin", "--dry-run", dir, versionsFile), 0);
  assert.deepEqual(err, []);
  assert.equal(await readFile(join(dir, "package.json"), "utf8"), before);
  assert.equal(
    out[0],
    [
      "--- package.json",
      "+++ package.json",
      "@@ -1,5 +1,5 @@",
      " {",
      "   \"dependencies\": {",
      "-    \"lodash\": \"^1.2.3\"",
      "+    \"lodash\": \"1.5.0\"",
      "   }",
      " }",
    ].join("\n"),
  );

  out = [];
  assert.equal(await pin("pin", dir, versionsFile, "--dry-run"), 0);
  assert.equal(out[0], [
    "--- package.json",
    "+++ package.json",
    "@@ -1,5 +1,5 @@",
    " {",
    "   \"dependencies\": {",
    "-    \"lodash\": \"^1.2.3\"",
    "+    \"lodash\": \"1.5.0\"",
    "   }",
    " }",
  ].join("\n"));
  assert.equal(await readFile(join(dir, "package.json"), "utf8"), before);
});

test("pin rewrites ranges to the highest accepted exact version", async () => {
  await writeVersions({
    lodash: ["1.2.3", "1.5.0", "1.5.1-rc.1", "2.0.0"],
    ms: ["2.1.4", "2.2.0"],
    debug: ["1.0.0", "1.2.0"],
    local: ["9.9.9"],
    kept: ["1.2.3", "1.2.4"],
  });
  await writePkg("package.json", {
    name: "root",
    dependencies: {
      kept: "1.2.3",
      local: "file:../local",
      lodash: "^1.2.3",
    },
    devDependencies: { ms: "~2.1.3" },
    optionalDependencies: { debug: "^1.0.0" },
    peerDependencies: { react: "^17.0.2" },
  });
  await writePkg("packages/web/package.json", {
    dependencies: { "left-pad": "^1.1.0" },
  });
  await writePkg("node_modules/lodash/package.json", {
    dependencies: { lodash: "^0.1.0" },
  });
  const nestedBefore = await readFile(join(dir, "packages/web/package.json"), "utf8");
  const vendoredBefore = await readFile(join(dir, "node_modules/lodash/package.json"), "utf8");

  assert.equal(await pin("pin", dir, versionsFile), 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    "package.json [dependencies] lodash: ^1.2.3 -> 1.5.0",
    "package.json [devDependencies] ms: ~2.1.3 -> 2.1.4",
    "package.json [optionalDependencies] debug: ^1.0.0 -> 1.2.0",
  ]);

  const root = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
    name: string;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    optionalDependencies: Record<string, string>;
    peerDependencies: Record<string, string>;
  };
  assert.equal(root.name, "root");
  assert.equal(root.dependencies.lodash, "1.5.0");
  assert.equal(root.dependencies.kept, "1.2.3");
  assert.equal(root.dependencies.local, "file:../local");
  assert.equal(root.devDependencies.ms, "2.1.4");
  assert.equal(root.optionalDependencies.debug, "1.2.0");
  assert.equal(root.peerDependencies.react, "^17.0.2");
  assert.equal(await readFile(join(dir, "packages/web/package.json"), "utf8"), nestedBefore);
  assert.equal(await readFile(join(dir, "node_modules/lodash/package.json"), "utf8"), vendoredBefore);

  const written = await readFile(join(dir, "package.json"), "utf8");
  out = [];
  assert.equal(await pin("pin", dir, versionsFile), 0);
  assert.deepEqual(out, ["No ranges to pin."]);
  assert.equal(await readFile(join(dir, "package.json"), "utf8"), written);
});

test("a leading v in the catalog is pinned as a canonical version", async () => {
  await writeVersions({ marked: ["v1.0.0", "v1.2.0"] });
  await writePkg("package.json", { dependencies: { marked: "^1.0.0" } });
  assert.equal(await pin("pin", dir, versionsFile), 0);
  assert.deepEqual(out, ["package.json [dependencies] marked: ^1.0.0 -> 1.2.0"]);
  const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
    dependencies: Record<string, string>;
  };
  assert.equal(pkg.dependencies.marked, "1.2.0");
});

test("pin fails on a bad directory, catalog, or package.json", async () => {
  await writePkg("package.json", { dependencies: { react: "^17.0.2" } });
  await writeVersions({ react: ["17.0.2", "17.0.5"] });
  assert.equal(await pin("pin", join(dir, "missing"), versionsFile), 2);
  assert.match(err[0], /not a directory/);
  assert.deepEqual(out, []);

  err = [];
  assert.equal(await pin("pin", dir, join(dir, "missing.json")), 2);
  assert.match(err[0], /cannot read versions/);

  err = [];
  await writeFile(versionsFile, JSON.stringify({ react: ["17"] }));
  assert.equal(await pin("pin", dir, versionsFile), 2);
  assert.match(err[0], /invalid versions for react/);

  err = [];
  out = [];
  await writeVersions({ react: ["17.0.2", "17.0.5"] });
  await writeFile(join(dir, "package.json"), "{");
  assert.equal(await pin("pin", "--dry-run", dir, versionsFile), 2);
  assert.match(err[0], /invalid JSON in package\.json/);
  assert.deepEqual(out, []);
});

test("pin rejects bad arguments", async () => {
  assert.equal(await pin("pin", dir), 2);
  assert.match(err[0], /pin: expected <dir> <versions\.json>/);

  err = [];
  out = [];
  assert.equal(await pin("pin", "--write", dir, versionsFile), 2);
  assert.match(err[0], /unknown option --write/);
  assert.deepEqual(out, []);
});

test("help mentions the pin command", async () => {
  assert.equal(await pin(), 0);
  assert.match(out[0], /r9-semver pin \[--dry-run\] <dir> <versions\.json>/);
  assert.match(out[0], /highest exact version/);
  assert.match(out[0], /unified diff and does not write/);
});

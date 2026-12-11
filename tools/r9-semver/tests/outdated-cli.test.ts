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
  dir = await mkdtemp(join(tmpdir(), "r9-semver-outdated-"));
  versionsFile = join(dir, "versions.json");
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const outdated = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(rel: string, pkg: unknown) {
  const abs = join(dir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, JSON.stringify(pkg, null, 2));
}

async function writeVersions(catalog: Record<string, string[]>) {
  await writeFile(versionsFile, JSON.stringify(catalog, null, 2));
}

test("prints a drift table for the highest available version", async () => {
  await writeVersions({
    chalk: ["1.0.0", "2.0.0"],
    "left-pad": ["1.1.2", "1.1.0"],
    lodash: ["1.4.0", "1.5.0", "1.0.0"],
    react: ["17.0.2", "18.2.0", "16.14.0"],
    rc: ["1.2.3-rc.1", "1.2.3"],
    ms: ["2.0.0", "2.2.0", "2.1.3"],
    ok: ["1.2.0", "1.4.0"],
  });
  await writePkg("package.json", {
    dependencies: {
      chalk: "1.x",
      "left-pad": "1.1.0",
      lodash: "1.2.3 - 1.4.0",
      react: "^17.0.2",
      rc: "1.2.3-rc.1",
      ok: "^1.2.0",
      local: "file:../local",
      ghost: "1.0.0",
    },
    devDependencies: { ms: "~2.1.3" },
  });
  await writePkg("node_modules/react/package.json", {
    dependencies: { react: "0.14.0" },
  });
  await writePkg("packages/web/package.json", {
    peerDependencies: { react: "~18.1.0" },
  });

  assert.equal(await outdated("outdated", dir, versionsFile), 1);
  assert.deepEqual(err, []);
  assert.equal(
    out[0],
    [
      "Package   Range          Latest  Drift       Field             File",
      "--------  -------------  ------  ----------  ----------------  -------------------------",
      "chalk     1.x            2.0.0   major       dependencies      package.json",
      "left-pad  1.1.0          1.1.2   patch       dependencies      package.json",
      "lodash    1.2.3 - 1.4.0  1.5.0   minor       dependencies      package.json",
      "rc        1.2.3-rc.1     1.2.3   prerelease  dependencies      package.json",
      "react     ^17.0.2        18.2.0  major       dependencies      package.json",
      "ms        ~2.1.3         2.2.0   minor       devDependencies   package.json",
      "react     ~18.1.0        18.2.0  minor       peerDependencies  packages/web/package.json",
    ].join("\n"),
  );
});

test("--json reports the same drift rows", async () => {
  await writeVersions({ chalk: ["1.5.0", "2.0.0"], ok: ["1.3.0", "1.4.0"] });
  await writePkg("package.json", {
    dependencies: { chalk: "1.x", ok: "^1.2.0" },
  });
  for (const argv of [
    ["outdated", "--json", dir, versionsFile],
    ["outdated", dir, "--json", versionsFile],
    ["outdated", dir, versionsFile, "--json"],
  ]) {
    out = [];
    err = [];
    assert.equal(await outdated(...argv), 1);
    assert.deepEqual(JSON.parse(out[0]), {
      ok: false,
      outdated: [
        {
          file: "package.json",
          field: "dependencies",
          name: "chalk",
          range: "1.x",
          latest: "2.0.0",
          drift: "major",
        },
      ],
    });
  }
});

test("optional dependencies are compared against the highest version", async () => {
  await writeVersions({ fsevents: ["1.2.0", "2.3.2", "2.0.0"] });
  await writePkg("package.json", {
    optionalDependencies: { fsevents: "^1.2.0" },
  });
  assert.equal(await outdated("outdated", "--json", dir, versionsFile), 1);
  assert.deepEqual(JSON.parse(out[0]).outdated, [
    {
      file: "package.json",
      field: "optionalDependencies",
      name: "fsevents",
      range: "^1.2.0",
      latest: "2.3.2",
      drift: "major",
    },
  ]);
});

test("a current tree reports that nothing is outdated", async () => {
  await writeVersions({ lodash: ["0.1.0", "1.5.0", "1.2.0"] });
  await writePkg("packages/api/package.json", {
    dependencies: { lodash: "^1.2.0" },
  });
  assert.equal(await outdated("outdated", dir, versionsFile), 0);
  assert.deepEqual(out, ["No outdated dependencies."]);

  out = [];
  assert.equal(await outdated("outdated", "--json", dir, versionsFile), 0);
  assert.deepEqual(JSON.parse(out[0]), { ok: true, outdated: [] });
});

test("a leading v in the catalog is canonicalized to the highest version", async () => {
  await writeVersions({ marked: ["v1.2.0", "v2.0.0-rc.1", "v1.9.9"] });
  await writePkg("package.json", { dependencies: { marked: "^1.0.0" } });
  assert.equal(await outdated("outdated", "--json", dir, versionsFile), 1);
  assert.equal(JSON.parse(out[0]).outdated[0].latest, "2.0.0-rc.1");
  assert.equal(JSON.parse(out[0]).outdated[0].drift, "major");
});

test("outdated fails on a bad catalog, directory, or package.json", async () => {
  await writePkg("package.json", { dependencies: { react: "^17.0.2" } });
  assert.equal(await outdated("outdated", dir, join(dir, "missing.json")), 2);
  assert.match(err[0], /cannot read versions/);

  err = [];
  out = [];
  assert.equal(await outdated("outdated", "--json", dir, join(dir, "missing.json")), 2);
  assert.deepEqual(err, []);
  assert.equal(JSON.parse(out[0]).ok, false);
  assert.match(JSON.parse(out[0]).error, /cannot read versions/);

  err = [];
  out = [];
  await writeFile(versionsFile, "{");
  assert.equal(await outdated("outdated", dir, versionsFile), 2);
  assert.match(err[0], /invalid JSON/);

  err = [];
  await writeFile(versionsFile, "[]\n");
  assert.equal(await outdated("outdated", dir, versionsFile), 2);
  assert.match(err[0], /expected an object/);

  err = [];
  await writeFile(versionsFile, JSON.stringify({ react: "18.2.0" }));
  assert.equal(await outdated("outdated", dir, versionsFile), 2);
  assert.match(err[0], /invalid versions for react/);

  err = [];
  await writeFile(versionsFile, JSON.stringify({ react: [] }));
  assert.equal(await outdated("outdated", dir, versionsFile), 2);
  assert.match(err[0], /invalid versions for react/);

  err = [];
  await writeFile(versionsFile, JSON.stringify({ react: ["17"] }));
  assert.equal(await outdated("outdated", dir, versionsFile), 2);
  assert.match(err[0], /invalid versions for react/);

  err = [];
  await writeVersions({ react: ["18.2.0", "17.0.2"] });
  assert.equal(await outdated("outdated", join(dir, "nope"), versionsFile), 2);
  assert.match(err[0], /not a directory/);

  err = [];
  out = [];
  await writeFile(join(dir, "package.json"), "{");
  assert.equal(await outdated("outdated", "--json", dir, versionsFile), 2);
  assert.deepEqual(err, []);
  assert.equal(JSON.parse(out[0]).ok, false);
  assert.match(JSON.parse(out[0]).error, /invalid JSON in package\.json/);
});

test("outdated rejects bad arguments", async () => {
  assert.equal(await outdated("outdated", dir), 2);
  assert.match(err[0], /expected <dir> <versions\.json>/);

  err = [];
  out = [];
  assert.equal(await outdated("outdated", "--json", "--nope"), 2);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "outdated: unknown option --nope" });
  assert.deepEqual(err, []);
});

test("help mentions the outdated command", async () => {
  assert.equal(await outdated(), 0);
  assert.match(out[0], /r9-semver outdated \[--json\] \[--format table\|markdown\] <dir> <versions\.json>/);
  assert.match(out[0], /highest version is latest/);
  assert.match(out[0], /skipping node_modules/);
});

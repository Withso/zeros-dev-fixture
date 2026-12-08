import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";

let dir: string;
let out: string[];
let err: string[];
let licensesFile: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r9-semver-licenses-"));
  licensesFile = join(dir, "licenses.json");
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const licenses = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(rel: string, pkg: unknown) {
  const abs = join(dir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, `${JSON.stringify(pkg, null, 2)}\n`);
}

async function writeLicenses(catalog: Record<string, string>) {
  await writeFile(licensesFile, `${JSON.stringify(catalog, null, 2)}\n`);
}

test("lists every declaration and flags denied license ids", async () => {
  await writeLicenses({
    dual: "MIT OR GPL-3.0",
    eslint: "MIT",
    "left-pad": "WTFPL",
    lodash: "MIT",
    react: "Apache-2.0 WITH LLVM-exception",
    copyleft: "GPL-3.0-only",
  });
  await writePkg("package.json", {
    dependencies: {
      dual: "^1.0.0",
      "left-pad": "1.0.0",
      lodash: "^4.0.0",
      missing: "^1.0.0",
    },
    devDependencies: { react: "^18.0.0" },
  });
  await writePkg("packages/web/package.json", {
    dependencies: { "left-pad": "^1.1.0", copyleft: "^1.0.0" },
    peerDependencies: { eslint: "^8.0.0" },
  });
  await writePkg("node_modules/bad/package.json", {
    dependencies: { bad: "GPL-3.0" },
  });

  assert.equal(await licenses("licenses", "--deny", "WTFPL", "--deny=GPL-3.0,Apache-2.0", dir, licensesFile), 1);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    "package.json [dependencies] dual: MIT OR GPL-3.0 denied",
    "package.json [dependencies] left-pad: WTFPL denied",
    "package.json [dependencies] lodash: MIT",
    "package.json [dependencies] missing: unknown",
    "package.json [devDependencies] react: Apache-2.0 WITH LLVM-exception denied",
    "packages/web/package.json [dependencies] copyleft: GPL-3.0-only",
    "packages/web/package.json [dependencies] left-pad: WTFPL denied",
    "packages/web/package.json [peerDependencies] eslint: MIT",
  ]);
});

test("--json reports allowed, denied, and unknown licenses", async () => {
  await writeLicenses({ lodash: "MIT", "left-pad": "WTFPL" });
  await writePkg("package.json", {
    dependencies: { "left-pad": "1.0.0", lodash: "^4.0.0", missing: "^1.0.0" },
  });
  for (const argv of [
    ["licenses", "--json", "--deny", "WTFPL", dir, licensesFile],
    ["licenses", dir, "--deny", "WTFPL", "--json", licensesFile],
    ["licenses", dir, licensesFile, "--json", "--deny=WTFPL"],
  ]) {
    out = [];
    err = [];
    assert.equal(await licenses(...argv), 1);
    assert.deepEqual(err, []);
    assert.deepEqual(JSON.parse(out[0]), {
      ok: false,
      deny: ["WTFPL"],
      dependencies: [
        { file: "package.json", field: "dependencies", name: "left-pad", license: "WTFPL", status: "denied" },
        { file: "package.json", field: "dependencies", name: "lodash", license: "MIT", status: "allowed" },
        { file: "package.json", field: "dependencies", name: "missing", license: null, status: "unknown" },
      ],
    });
  }
});

test("without --deny every known license is listed and the command succeeds", async () => {
  await writeLicenses({ lodash: " MIT ", dual: "MIT OR GPL-3.0" });
  await writePkg("package.json", { dependencies: { dual: "^1.0.0", lodash: "^4.0.0" } });
  assert.equal(await licenses("licenses", dir, licensesFile), 0);
  assert.deepEqual(out, [
    "package.json [dependencies] dual: MIT OR GPL-3.0",
    "package.json [dependencies] lodash: MIT",
  ]);

  out = [];
  assert.equal(await licenses("licenses", "--deny", "mit", dir, licensesFile), 0);
  assert.deepEqual(out, [
    "package.json [dependencies] dual: MIT OR GPL-3.0",
    "package.json [dependencies] lodash: MIT",
  ]);
});

test("an empty tree reports that there are no dependencies", async () => {
  await writeLicenses({});
  assert.equal(await licenses("licenses", "--deny", "MIT", dir, licensesFile), 0);
  assert.deepEqual(out, ["No dependencies."]);

  out = [];
  assert.equal(await licenses("licenses", "--json", dir, licensesFile), 0);
  assert.deepEqual(JSON.parse(out[0]), { ok: true, deny: [], dependencies: [] });
});

test("licenses fails on a bad directory, catalog, or package.json", async () => {
  await writePkg("package.json", { dependencies: { react: "^18.0.0" } });
  await writeLicenses({ react: "MIT" });
  assert.equal(await licenses("licenses", join(dir, "missing"), licensesFile), 2);
  assert.match(err[0], /not a directory/);
  assert.deepEqual(out, []);

  err = [];
  assert.equal(await licenses("licenses", dir, join(dir, "missing.json")), 2);
  assert.match(err[0], /cannot read licenses/);

  err = [];
  await writeFile(licensesFile, "{");
  assert.equal(await licenses("licenses", dir, licensesFile), 2);
  assert.match(err[0], /invalid JSON/);

  err = [];
  await writeFile(licensesFile, "[]\n");
  assert.equal(await licenses("licenses", dir, licensesFile), 2);
  assert.match(err[0], /expected an object/);

  err = [];
  await writeFile(licensesFile, JSON.stringify({ react: "" }));
  assert.equal(await licenses("licenses", dir, licensesFile), 2);
  assert.match(err[0], /invalid license for react/);

  err = [];
  out = [];
  await writeLicenses({ react: "MIT" });
  await writeFile(join(dir, "package.json"), "{");
  assert.equal(await licenses("licenses", "--json", dir, licensesFile), 2);
  assert.deepEqual(err, []);
  assert.equal(JSON.parse(out[0]).ok, false);
  assert.match(JSON.parse(out[0]).error, /invalid JSON in package\.json/);
});

test("licenses rejects bad arguments", async () => {
  assert.equal(await licenses("licenses", dir), 2);
  assert.match(err[0], /licenses: expected <dir> <licenses\.json>/);

  err = [];
  out = [];
  assert.equal(await licenses("licenses", dir, licensesFile, "--deny"), 2);
  assert.match(err[0], /--deny requires a license/);

  err = [];
  out = [];
  assert.equal(await licenses("licenses", "--json", "--nope"), 2);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "licenses: unknown option --nope" });
  assert.deepEqual(err, []);
});

test("help mentions the licenses command", async () => {
  assert.equal(await licenses(), 0);
  assert.match(out[0], /r9-semver licenses \[--json\] \[--deny <license>\] <dir> <licenses\.json>/);
  assert.match(out[0], /OR or AND expression/);
});

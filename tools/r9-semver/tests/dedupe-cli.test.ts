import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";

let dir: string;
let out: string[];
let err: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r9-semver-dedupe-"));
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const dedupe = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(rel: string, pkg: unknown) {
  const abs = join(dir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, `${JSON.stringify(pkg, null, 2)}\n`);
}

test("reports the intersection of different ranges and a conflict when none overlap", async () => {
  await writePkg("package.json", {
    dependencies: { lodash: "^1.2", react: "^17.0.2", once: "^1.0.0" },
    devDependencies: { ms: "~2.1.3" },
  });
  await writePkg("packages/web/package.json", {
    dependencies: { lodash: "~1.5.1", debug: "1.4.0" },
    peerDependencies: { react: "^18.0.0" },
    devDependencies: { ms: "~2.1.3" },
  });
  await writePkg("packages/api/package.json", {
    dependencies: { lodash: "1.5.4", chalk: "^4.0.0" },
    optionalDependencies: { debug: "^1.2.0" },
  });
  await writePkg("node_modules/react/package.json", {
    dependencies: { react: "0.14.0" },
  });

  assert.equal(await dedupe("dedupe", dir), 1);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    "debug  1.4.0",
    "  packages/api/package.json [optionalDependencies] ^1.2.0",
    "  packages/web/package.json [dependencies] 1.4.0",
    "lodash  1.5.4",
    "  package.json [dependencies] ^1.2",
    "  packages/api/package.json [dependencies] 1.5.4",
    "  packages/web/package.json [dependencies] ~1.5.1",
    "react  conflict",
    "  package.json [dependencies] ^17.0.2",
    "  packages/web/package.json [peerDependencies] ^18.0.0",
  ]);
});

test("the same range in several manifests is not a duplicate", async () => {
  await writePkg("package.json", {
    dependencies: { lodash: "  ^1.2.0  ", left: "^1.0.0" },
  });
  await writePkg("packages/web/package.json", {
    devDependencies: { lodash: "^1.2.0" },
  });
  assert.equal(await dedupe("dedupe", dir), 0);
  assert.deepEqual(out, ["No duplicate dependency ranges."]);
});

test("different fields in one manifest are compared", async () => {
  await writePkg("package.json", {
    dependencies: { ms: "^2.0.0" },
    devDependencies: { ms: "~2.1.3" },
  });
  assert.equal(await dedupe("dedupe", "--json", dir), 1);
  assert.deepEqual(JSON.parse(out[0]), {
    ok: false,
    duplicates: [
      {
        name: "ms",
        status: "overlap",
        intersection: ">=2.1.3 <2.2.0-0",
        declarations: [
          { file: "package.json", field: "dependencies", range: "^2.0.0" },
          { file: "package.json", field: "devDependencies", range: "~2.1.3" },
        ],
      },
    ],
  });
});

test("--json reports overlaps and conflicts", async () => {
  await writePkg("package.json", { dependencies: { lodash: "^1.2", react: "^17.0.2" } });
  await writePkg("packages/web/package.json", {
    dependencies: { lodash: "~1.5.1", react: "^18.0.0" },
  });
  for (const argv of [
    ["dedupe", "--json", dir],
    ["dedupe", dir, "--json"],
  ]) {
    out = [];
    err = [];
    assert.equal(await dedupe(...argv), 1);
    assert.deepEqual(err, []);
    assert.deepEqual(JSON.parse(out[0]), {
      ok: false,
      duplicates: [
        {
          name: "lodash",
          status: "overlap",
          intersection: ">=1.5.1 <1.6.0-0",
          declarations: [
            { file: "package.json", field: "dependencies", range: "^1.2" },
            { file: "packages/web/package.json", field: "dependencies", range: "~1.5.1" },
          ],
        },
        {
          name: "react",
          status: "conflict",
          intersection: null,
          declarations: [
            { file: "package.json", field: "dependencies", range: "^17.0.2" },
            { file: "packages/web/package.json", field: "dependencies", range: "^18.0.0" },
          ],
        },
      ],
    });
  }
});

test("a non-semver declaration conflicts with a semver range", async () => {
  await writePkg("package.json", { dependencies: { local: "file:../local" } });
  await writePkg("packages/web/package.json", { dependencies: { local: "^1.2.0" } });
  assert.equal(await dedupe("dedupe", dir), 1);
  assert.deepEqual(out, [
    "local  conflict",
    "  package.json [dependencies] file:../local",
    "  packages/web/package.json [dependencies] ^1.2.0",
  ]);

  out = [];
  await writePkg("packages/web/package.json", { dependencies: { local: "file:../local" } });
  assert.equal(await dedupe("dedupe", dir), 0);
  assert.deepEqual(out, ["No duplicate dependency ranges."]);
});

test("dedupe fails on a bad directory or package.json", async () => {
  assert.equal(await dedupe("dedupe", join(dir, "missing")), 2);
  assert.match(err[0], /not a directory/);
  assert.deepEqual(out, []);

  err = [];
  out = [];
  await writeFile(join(dir, "package.json"), "{");
  assert.equal(await dedupe("dedupe", "--json", dir), 2);
  assert.deepEqual(err, []);
  assert.equal(JSON.parse(out[0]).ok, false);
  assert.match(JSON.parse(out[0]).error, /invalid JSON in package\.json/);
});

test("dedupe rejects bad arguments", async () => {
  assert.equal(await dedupe("dedupe"), 2);
  assert.match(err[0], /dedupe: expected <dir>/);

  err = [];
  out = [];
  assert.equal(await dedupe("dedupe", "--json", "--nope"), 2);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "dedupe: unknown option --nope" });
  assert.deepEqual(err, []);
});

test("help mentions the dedupe command", async () => {
  assert.equal(await dedupe(), 0);
  assert.match(out[0], /r9-semver dedupe \[--json\] \[--format table\|markdown\] <dir>/);
  assert.match(out[0], /intersection/);
  assert.match(out[0], /conflict/);
});

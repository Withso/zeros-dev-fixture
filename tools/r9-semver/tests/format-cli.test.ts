import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { run } from "../src/cli.ts";
import { alignTable, markdownTable } from "../src/report.ts";

let dir: string;
let out: string[];
let err: string[];
let versionsFile: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r9-semver-format-"));
  versionsFile = join(dir, "versions.json");
  out = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const cli = (...argv: string[]) =>
  run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });

async function writePkg(rel: string, pkg: unknown) {
  const abs = join(dir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, `${JSON.stringify(pkg, null, 2)}\n`);
}

async function writeVersions(catalog: Record<string, string[]>) {
  await writeFile(versionsFile, `${JSON.stringify(catalog, null, 2)}\n`);
}

const CHECK_HEADERS = ["Package", "Spec", "Reason", "Field", "File"];
const OUTDATED_HEADERS = ["Package", "Range", "Latest", "Drift", "Field", "File"];
const SUGGEST_HEADERS = ["Package", "From", "To", "Latest", "Reason", "Field", "File"];
const DEDUPE_HEADERS = ["Package", "Status", "Intersection", "Range", "Field", "File"];

test("check --format prints a table or markdown and a violation summary", async () => {
  await writePkg("package.json", {
    dependencies: { "left-pad": "1.1.0", lodash: "1.2.3", local: "file:../local" },
  });
  const rows = [
    ["left-pad", "1.1.0", "does not satisfy ^1.2", "dependencies", "package.json"],
    ["local", "file:../local", "is not a semver range", "dependencies", "package.json"],
  ];
  assert.equal(await cli("check", "--format", "table", dir, "^1.2"), 1);
  assert.deepEqual(out, [
    alignTable(CHECK_HEADERS, rows),
    "2 violations (1 outside, 1 not semver).",
  ]);

  out = [];
  assert.equal(await cli("check", dir, "^1.2", "--format=markdown"), 1);
  assert.deepEqual(out, [
    markdownTable(CHECK_HEADERS, rows),
    "2 violations (1 outside, 1 not semver).",
  ]);
});

test("check --format on a clean tree still prints a zero count", async () => {
  await writePkg("package.json", { dependencies: { lodash: "1.2.3" } });
  assert.equal(await cli("check", "--format", "markdown", dir, "^1.2"), 0);
  assert.deepEqual(out, ["No dependencies violate ^1.2.", "0 violations."]);
});

test("outdated --format adds drift counts to the table and to markdown", async () => {
  await writeVersions({
    chalk: ["1.0.0", "2.0.0"],
    "left-pad": ["1.1.0", "1.1.2"],
    ok: ["1.2.0", "1.4.0"],
  });
  await writePkg("package.json", {
    dependencies: { chalk: "1.x", "left-pad": "1.1.0", ok: "^1.2.0" },
  });
  const rows = [
    ["chalk", "1.x", "2.0.0", "major", "dependencies", "package.json"],
    ["left-pad", "1.1.0", "1.1.2", "patch", "dependencies", "package.json"],
  ];
  assert.equal(await cli("outdated", "--format", "table", dir, versionsFile), 1);
  assert.equal(out[0], alignTable(OUTDATED_HEADERS, rows));
  assert.equal(out[1], "2 outdated dependencies (1 major, 1 patch).");

  out = [];
  assert.equal(await cli("outdated", "--format=markdown", dir, versionsFile), 1);
  assert.equal(out[0], markdownTable(OUTDATED_HEADERS, rows));
  assert.equal(out[1], "2 outdated dependencies (1 major, 1 patch).");
});

test("suggest --format prints a summary and --write still updates package.json", async () => {
  await writeVersions({ lodash: ["1.2.3", "1.4.0", "2.0.0"] });
  await writePkg("package.json", { name: "root", dependencies: { lodash: "~1.2.3" } });
  const rows = [["lodash", "~1.2.3", "^1.2.3", "1.4.0", "outdated", "dependencies", "package.json"]];
  assert.equal(await cli("suggest", "--format", "table", "--write", dir, "*", versionsFile), 1);
  assert.deepEqual(out, [
    alignTable(SUGGEST_HEADERS, rows),
    "1 suggestion (1 outdated).",
  ]);
  const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
    dependencies: Record<string, string>;
  };
  assert.equal(pkg.dependencies.lodash, "^1.2.3");

  out = [];
  await writePkg("package.json", { dependencies: { marked: "^1.0.0" } });
  await writeVersions({ marked: ["1.2.0", "1.8.0"] });
  assert.equal(await cli("suggest", "--format", "markdown", dir, "^1.5.0", versionsFile), 1);
  assert.equal(out[0], markdownTable(SUGGEST_HEADERS, [
    ["marked", "^1.0.0", "1.8.0", "1.8.0", "violation", "dependencies", "package.json"],
  ]));
  assert.equal(out[1], "1 suggestion (1 violation).");
});

test("dedupe --format counts overlaps and conflicts", async () => {
  await writePkg("package.json", { dependencies: { lodash: "^1.2", react: "^17.0.2" } });
  await writePkg("packages/web/package.json", {
    dependencies: { lodash: "~1.5.1", react: "^18.0.0" },
  });
  const rows = [
    ["lodash", "overlap", ">=1.5.1 <1.6.0-0", "^1.2", "dependencies", "package.json"],
    ["lodash", "overlap", ">=1.5.1 <1.6.0-0", "~1.5.1", "dependencies", "packages/web/package.json"],
    ["react", "conflict", "-", "^17.0.2", "dependencies", "package.json"],
    ["react", "conflict", "-", "^18.0.0", "dependencies", "packages/web/package.json"],
  ];
  assert.equal(await cli("dedupe", "--format", "table", dir), 1);
  assert.deepEqual(out, [
    alignTable(DEDUPE_HEADERS, rows),
    "2 duplicates (1 overlap, 1 conflict).",
  ]);

  out = [];
  assert.equal(await cli("dedupe", "--format", "markdown", dir), 1);
  assert.equal(out[0], markdownTable(DEDUPE_HEADERS, rows));
  assert.equal(out[1], "2 duplicates (1 overlap, 1 conflict).");
});

test("an empty formatted dedupe report includes a zero count", async () => {
  await writePkg("package.json", { dependencies: { lodash: "^1.2.0" } });
  assert.equal(await cli("dedupe", "--format", "table", dir), 0);
  assert.deepEqual(out, ["No duplicate dependency ranges.", "0 duplicates."]);
});

test("--format rejects unknown values, a missing value, repeats, and --json", async () => {
  await writePkg("package.json", { dependencies: { lodash: "1.2.3" } });
  assert.equal(await cli("check", "--format", "csv", dir, "^1.2"), 2);
  assert.match(err[0], /invalid format: csv/);
  assert.deepEqual(out, []);

  err = [];
  assert.equal(await cli("outdated", dir, versionsFile, "--format"), 2);
  assert.match(err[0], /--format requires table or markdown/);

  err = [];
  assert.equal(await cli("suggest", "--format", "table", "--format", "markdown", dir, "*", versionsFile), 2);
  assert.match(err[0], /--format was given more than once/);

  err = [];
  out = [];
  assert.equal(await cli("dedupe", "--json", "--format", "table", dir), 2);
  assert.deepEqual(err, []);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "dedupe: --json cannot be combined with --format" });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { coerceVersion, parse } from "../src/index.ts";

let out: string[];
let err: string[];

const coerce = (...argv: string[]) => {
  out = [];
  err = [];
  return run(["coerce", ...argv], { out: (line) => out.push(line), err: (line) => err.push(line) });
};

test("coerceVersion pads, trims, and drops extra numeric components", () => {
  assert.deepEqual(coerceVersion("v1"), { ok: true, input: "v1", version: "1.0.0" });
  assert.deepEqual(coerceVersion("V1.2"), { ok: true, input: "V1.2", version: "1.2.0" });
  assert.deepEqual(coerceVersion("1.2"), { ok: true, input: "1.2", version: "1.2.0" });
  assert.deepEqual(coerceVersion("1.2.3.4"), { ok: true, input: "1.2.3.4", version: "1.2.3" });
  assert.deepEqual(coerceVersion("1.2.3.4.5"), { ok: true, input: "1.2.3.4.5", version: "1.2.3" });
  assert.deepEqual(coerceVersion(" =1.2.3 "), { ok: true, input: " =1.2.3 ", version: "1.2.3" });
  assert.deepEqual(coerceVersion(">= 1.2"), { ok: true, input: ">= 1.2", version: "1.2.0" });
  assert.deepEqual(coerceVersion("^1.2.3"), { ok: true, input: "^1.2.3", version: "1.2.3" });
  assert.deepEqual(coerceVersion("==v1.2.3-rc.1+BUILD.5"), {
    ok: true,
    input: "==v1.2.3-rc.1+BUILD.5",
    version: "1.2.3-rc.1+BUILD.5",
  });
  assert.deepEqual(coerceVersion("1.2-beta"), { ok: true, input: "1.2-beta", version: "1.2.0-beta" });
  assert.deepEqual(coerceVersion("1.2.3+001"), { ok: true, input: "1.2.3+001", version: "1.2.3+001" });
  const coerced = coerceVersion("v1");
  assert.equal(coerced.ok, true);
  if (coerced.ok) assert.deepEqual(parse(coerced.version), parse("1.0.0"));
});

test("coerceVersion reports why a string is not a version", () => {
  assert.deepEqual(coerceVersion(""), { ok: false, input: "", reason: "empty version" });
  assert.deepEqual(coerceVersion("   "), { ok: false, input: "   ", reason: "empty version" });
  assert.deepEqual(coerceVersion("latest"), { ok: false, input: "latest", reason: "no version number" });
  assert.deepEqual(coerceVersion("="), { ok: false, input: "=", reason: "no version number" });
  assert.deepEqual(coerceVersion("01.2.3"), { ok: false, input: "01.2.3", reason: "leading zero in major" });
  assert.deepEqual(coerceVersion("1.02.3"), { ok: false, input: "1.02.3", reason: "leading zero in minor" });
  assert.deepEqual(coerceVersion("1.2.03"), { ok: false, input: "1.2.03", reason: "leading zero in patch" });
  assert.deepEqual(coerceVersion("1.2.3-01"), { ok: false, input: "1.2.3-01", reason: "invalid prerelease" });
  assert.deepEqual(coerceVersion("1.2.3-"), { ok: false, input: "1.2.3-", reason: "invalid prerelease" });
  assert.deepEqual(coerceVersion("1.2.3+"), { ok: false, input: "1.2.3+", reason: "invalid build metadata" });
  assert.deepEqual(coerceVersion("1.2.3.4-beta"), { ok: false, input: "1.2.3.4-beta", reason: "invalid version" });
  assert.deepEqual(coerceVersion("foo1.2.3"), { ok: false, input: "foo1.2.3", reason: "invalid version" });
});

test("coerce prints a canonical version", async () => {
  assert.equal(await coerce("v1"), 0);
  assert.deepEqual(out, ["1.0.0"]);
  assert.deepEqual(err, []);

  assert.equal(await coerce(" =1.2.3 "), 0);
  assert.deepEqual(out, ["1.2.3"]);

  assert.equal(await coerce("1.2.3.4"), 0);
  assert.deepEqual(out, ["1.2.3"]);

  assert.equal(await coerce("1.2"), 0);
  assert.deepEqual(out, ["1.2.0"]);
});

test("coerce explains a failure on stderr", async () => {
  assert.equal(await coerce("latest"), 1);
  assert.deepEqual(out, []);
  assert.deepEqual(err, ["cannot coerce: no version number"]);

  assert.equal(await coerce("1.02.3"), 1);
  assert.deepEqual(err, ["cannot coerce: leading zero in minor"]);
});

test("--json reports a coerced version or the reason", async () => {
  assert.equal(await coerce("--json", "v1"), 0);
  assert.deepEqual(JSON.parse(out[0]), { ok: true, input: "v1", version: "1.0.0" });

  assert.equal(await coerce("1.2.3.4", "--json"), 0);
  assert.deepEqual(JSON.parse(out[0]), { ok: true, input: "1.2.3.4", version: "1.2.3" });

  assert.equal(await coerce("--json", " =1.2.3 "), 0);
  assert.deepEqual(JSON.parse(out[0]), { ok: true, input: " =1.2.3 ", version: "1.2.3" });

  assert.equal(await coerce("--json", "latest"), 1);
  assert.deepEqual(err, []);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, input: "latest", reason: "no version number" });
});

test("coerce rejects a missing version", async () => {
  assert.equal(await coerce(), 2);
  assert.match(err[0], /coerce: expected <version>/);
  assert.deepEqual(out, []);

  assert.equal(await coerce("--json"), 2);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "coerce: expected <version>" });
  assert.deepEqual(err, []);

  assert.equal(await coerce("--nope", "1.2.3"), 2);
  assert.match(err[0], /unknown option --nope/);
});

test("help mentions coerce", async () => {
  out = [];
  err = [];
  assert.equal(await run([], { out: (line) => out.push(line), err: (line) => err.push(line) }), 0);
  assert.match(out[0], /r8-semver coerce \[--json\] <version>/);
});

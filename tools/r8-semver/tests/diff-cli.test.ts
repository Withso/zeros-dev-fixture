import assert from "node:assert/strict";
import { test } from "node:test";
import { run } from "../src/cli.ts";
import { diffVersions } from "../src/index.ts";

let out: string[];
let err: string[];

const diff = (...argv: string[]) => {
  out = [];
  err = [];
  return run(["diff", ...argv], { out: (line) => out.push(line), err: (line) => err.push(line) });
};

test("diffVersions names the highest component that changed", () => {
  assert.equal(diffVersions("1.2.3", "2.0.0"), "major");
  assert.equal(diffVersions("2.0.0", "1.2.3"), "major");
  assert.equal(diffVersions("1.2.3", "1.3.0"), "minor");
  assert.equal(diffVersions("1.3.0", "1.2.3"), "minor");
  assert.equal(diffVersions("1.2.3", "1.2.4"), "patch");
  assert.equal(diffVersions("1.2.4", "1.2.3"), "patch");
  assert.equal(diffVersions("1.2.3", "1.2.3"), "none");
  assert.equal(diffVersions("v1.2.3", "1.2.3"), "none");
  assert.equal(diffVersions("1.2.3+aaa", "1.2.3+bbb"), "none");
  assert.equal(diffVersions("1.2.3+build", "1.2.3"), "none");
  assert.equal(diffVersions("1.2.3-rc.1", "1.2.3"), "prerelease");
  assert.equal(diffVersions("1.2.3", "1.2.3-alpha"), "prerelease");
  assert.equal(diffVersions("1.2.3-alpha", "1.2.3-alpha.1"), "prerelease");
  assert.equal(diffVersions("1.2.3-beta.2", "1.2.3-beta.11"), "prerelease");
  assert.equal(diffVersions("1.2.3-rc.1", "1.2.4"), "patch");
  assert.equal(diffVersions("1.2.3-rc.1", "1.3.0"), "minor");
  assert.equal(diffVersions("1.2.3-rc.1", "2.0.0"), "major");
  assert.equal(diffVersions("1.0.0-9", "1.0.0-10"), "prerelease");
});

test("diff prints the change type", async () => {
  assert.equal(await diff("1.2.3", "1.3.0"), 0);
  assert.deepEqual(out, ["minor"]);
  assert.deepEqual(err, []);

  assert.equal(await diff("1.2.3+build.1", "v1.2.3+build.2"), 0);
  assert.deepEqual(out, ["none"]);

  assert.equal(await diff("1.2.3-alpha.1", "1.2.3-beta"), 0);
  assert.deepEqual(out, ["prerelease"]);

  assert.equal(await diff("0.1.0", "1.0.0-rc.1"), 0);
  assert.deepEqual(out, ["major"]);
});

test("--json reports both versions and the change", async () => {
  for (const argv of [
    ["--json", "1.2.3", "1.2.4"],
    ["1.2.3", "--json", "1.2.4"],
    ["1.2.3", "1.2.4", "--json"],
  ]) {
    assert.equal(await diff(...argv), 0);
    assert.deepEqual(err, []);
    assert.deepEqual(JSON.parse(out[0]), { from: "1.2.3", to: "1.2.4", change: "patch" });
  }

  assert.equal(await diff("--json", "1.0.0-rc.1", "1.0.0"), 0);
  assert.deepEqual(JSON.parse(out[0]), { from: "1.0.0-rc.1", to: "1.0.0", change: "prerelease" });
});

test("diff rejects a missing or invalid version", async () => {
  assert.equal(await diff("1.2.3"), 2);
  assert.match(err[0], /diff: expected <version> <version>/);
  assert.deepEqual(out, []);

  assert.equal(await diff("1.2.3", "1.2"), 2);
  assert.match(err[0], /invalid semver: 1\.2/);
  assert.deepEqual(out, []);

  assert.equal(await diff("--json", "nope", "1.0.0"), 2);
  assert.deepEqual(err, []);
  assert.deepEqual(JSON.parse(out[0]), { ok: false, error: "invalid semver: nope" });

  assert.equal(await diff("--nope", "1.0.0", "1.0.1"), 2);
  assert.match(err[0], /unknown option --nope/);
});

test("help mentions diff", async () => {
  out = [];
  err = [];
  assert.equal(await run([], { out: (line) => out.push(line), err: (line) => err.push(line) }), 0);
  assert.match(out[0], /r8-semver diff \[--json\] <version> <version>/);
});

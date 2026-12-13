import assert from "node:assert/strict";
import { test } from "node:test";
import { versionDrift } from "../src/index.ts";

test("versionDrift is null when latest satisfies the range", () => {
  assert.equal(versionDrift("^1.2.3", "1.2.3"), null);
  assert.equal(versionDrift("^1.2.3", "1.9.0"), null);
  assert.equal(versionDrift("^1.2.3", "1.2.3+sha"), null);
  assert.equal(versionDrift("~1.2.3", "1.2.9"), null);
  assert.equal(versionDrift("1.x", "1.9.0"), null);
  assert.equal(versionDrift("1.2.*", "1.2.8"), null);
  assert.equal(versionDrift("^1.2.3 || ^2.0.0", "2.3.0"), null);
  assert.equal(versionDrift(">=1.0.0", "3.0.0"), null);
  assert.equal(versionDrift("*", "9.9.9"), null);
});

test("versionDrift classifies how far latest sits outside the range", () => {
  assert.equal(versionDrift("1.2.3", "1.2.4"), "patch");
  assert.equal(versionDrift("1.2.3", "1.3.0"), "minor");
  assert.equal(versionDrift("1.2.3", "2.0.0"), "major");
  assert.equal(versionDrift("^1.2.3", "2.0.1"), "major");
  assert.equal(versionDrift("~1.2.3", "1.3.0"), "minor");
  assert.equal(versionDrift("~1.2.3", "2.0.0"), "major");
  assert.equal(versionDrift("1.2.*", "1.3.4"), "minor");
  assert.equal(versionDrift("1.x", "2.0.0"), "major");
  assert.equal(versionDrift("^0.2.3", "0.3.1"), "minor");
  assert.equal(versionDrift("^0.0.3", "0.0.4"), "patch");
  assert.equal(versionDrift("1.2.3 - 1.4.0", "1.5.0"), "minor");
  assert.equal(versionDrift("1.2.3 - 1.4.0", "2.0.0"), "major");
  assert.equal(versionDrift("1.2.3 - 2", "3.1.0"), "major");
  assert.equal(versionDrift("1.2.3-rc.1", "1.2.3"), "prerelease");
});

test("versionDrift ignores a latest version that is older than the range", () => {
  assert.equal(versionDrift("^2.0.0", "1.9.0"), null);
  assert.equal(versionDrift("2.0.0", "1.2.3"), null);
  assert.equal(versionDrift("^1.2.0 || ^3.0.0", "2.5.0"), "major");
  assert.equal(versionDrift("1.2.3 || 1.2.5", "1.2.6"), "patch");
});

test("versionDrift rejects an invalid latest version or range", () => {
  assert.throws(() => versionDrift("^1.2.3", "1.2"), /invalid semver/);
  assert.throws(() => versionDrift("latest", "1.2.3"), /invalid range/);
});

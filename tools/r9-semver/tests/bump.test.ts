import assert from "node:assert/strict";
import { test } from "node:test";
import { bump, format, parse } from "../src/index.ts";

test("bump major increments the major version", () => {
  assert.equal(bump("1.2.3", "major"), "2.0.0");
  assert.equal(bump("0.9.9", "major"), "1.0.0");
  assert.equal(bump("0.0.0", "major"), "1.0.0");
  assert.equal(bump("v9.9.9", "major"), "10.0.0");
});

test("bump minor increments the minor version", () => {
  assert.equal(bump("1.2.3", "minor"), "1.3.0");
  assert.equal(bump("0.0.1", "minor"), "0.1.0");
  assert.equal(bump(parse("1.4.5")!, "minor"), "1.5.0");
});

test("bump patch increments the patch version", () => {
  assert.equal(bump("1.2.3", "patch"), "1.2.4");
  assert.equal(bump("0.0.0", "patch"), "0.0.1");
  assert.equal(bump("1.2.9", "patch"), "1.2.10");
});

test("major and minor bumps clear the lower components", () => {
  assert.equal(bump("8.9.7", "major"), "9.0.0");
  assert.equal(bump("8.9.7", "minor"), "8.10.0");
  assert.equal(bump("8.9.7-alpha.1+build", "major"), "9.0.0");
  assert.equal(bump("1.2.3-alpha", "minor"), "1.3.0");
});

test("bump major promotes a prerelease on x.0.0", () => {
  assert.equal(bump("1.0.0-rc.1", "major"), "1.0.0");
  assert.equal(bump("0.0.0-1", "major"), "0.0.0");
  assert.equal(bump("2.0.0-alpha", "major"), "2.0.0");
  assert.equal(bump("1.0.1-rc.1", "major"), "2.0.0");
  assert.equal(bump("1.1.0-rc.1", "major"), "2.0.0");
});

test("bump minor and patch promote a prerelease of that component", () => {
  assert.equal(bump("1.2.0-rc.1", "minor"), "1.2.0");
  assert.equal(bump("1.2.0", "minor"), "1.3.0");
  assert.equal(bump("1.2.1-rc.1", "minor"), "1.3.0");
  assert.equal(bump("1.2.3-rc.1", "patch"), "1.2.3");
  assert.equal(bump("1.2.3-0", "patch"), "1.2.3");
});

test("bump drops build metadata without mutating the input", () => {
  const parsed = parse("1.2.3-rc.1+sha.1");
  assert.ok(parsed);
  assert.equal(bump(parsed, "patch"), "1.2.3");
  assert.equal(format(parsed), "1.2.3-rc.1+sha.1");
  assert.equal(bump("1.2.3+sha.1", "patch"), "1.2.4");
  assert.equal(bump("1.4.5+build", "major"), "2.0.0");
});

test("bump prerelease increments the prerelease", () => {
  assert.equal(bump("1.2.3", "prerelease"), "1.2.4-0");
  assert.equal(bump("1.2.4-0", "prerelease"), "1.2.4-1");
  assert.equal(bump("1.2.3-9", "prerelease"), "1.2.3-10");
  assert.equal(bump("1.2.3-alpha", "prerelease"), "1.2.3-alpha.0");
  assert.equal(bump("1.2.3-alpha.1", "prerelease"), "1.2.3-alpha.2");
  assert.equal(bump("1.2.3-alpha.1.beta", "prerelease"), "1.2.3-alpha.2.beta");
  assert.equal(bump("1.2.3-alpha.beta", "prerelease"), "1.2.3-alpha.beta.0");
  assert.equal(bump("1.2.3", "prerelease", "beta"), "1.2.4-beta.0");
  assert.equal(bump("1.2.4-beta.0", "prerelease", "beta"), "1.2.4-beta.1");
  assert.equal(bump("1.2.4-alpha.3", "prerelease", "beta"), "1.2.4-beta.0");
  assert.throws(() => bump("1.2.3", "prerelease", "01"), /invalid prerelease identifier/);
  assert.throws(() => bump("1.2.3", "prerelease", "beta.1"), /invalid prerelease identifier/);
  assert.throws(() => bump("1.2.3", "major", "beta"), /prerelease identifier/);
  assert.throws(() => bump("nope", "patch"), /invalid semver/);
  assert.throws(() => bump("1.2.3", "build" as "major"), /invalid release/);
});

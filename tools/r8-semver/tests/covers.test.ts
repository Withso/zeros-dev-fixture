import assert from "node:assert/strict";
import { test } from "node:test";
import { covers } from "../src/index.ts";

test("covers accepts versions and ranges inside the policy", () => {
  assert.equal(covers("^1.2", "1.2.3"), true);
  assert.equal(covers("^1.2", "1.2.3+build.1"), true);
  assert.equal(covers("^1.2", "v1.9.0"), true);
  assert.equal(covers("^1.2", "^1.2.3"), true);
  assert.equal(covers("^1.2", "~1.2.3"), true);
  assert.equal(covers("^1.2", ">=1.2.3 <2.0.0"), true);
  assert.equal(covers("^1.2", "1.2.3 || 1.4.0"), true);
  assert.equal(covers("^1.2", " ~1.2.3 "), true);
  assert.equal(covers(">=1.2.0 <2.0.0", "^1.5.0"), true);
  assert.equal(covers("^0.2.3", "~0.2.4"), true);
  assert.equal(covers("1.2.3", "1.2.3"), true);
  assert.equal(covers("^1.2.3-beta", "1.2.3-beta.1"), true);
  assert.equal(covers(">=0.0.0", "*"), true);
  assert.equal(covers("*", "1.2.3"), true);
});

test("covers rejects specs that can select a version outside the policy", () => {
  assert.equal(covers("^1.2", "2.0.0"), false);
  assert.equal(covers("^1.2", "1.1.9"), false);
  assert.equal(covers("^1.2", "^1.0.0"), false);
  assert.equal(covers("~1.2.3", "^1.2.3"), false);
  assert.equal(covers("^1.2", "1.2.3 || 2.0.0"), false);
  assert.equal(covers("^1.2", "*"), false);
  assert.equal(covers("^1.2", ">=1.2.3"), false);
  assert.equal(covers("1.2.3", "^1.2.3"), false);
  assert.equal(covers("^1.2", "1.2.3-beta"), false);
  assert.equal(covers("^0.2.3", "^0.2.0"), false);
  assert.equal(covers("^1.2", ">1.2.3"), false);
  assert.equal(covers("^1.2", "<=1.2.9"), false);
});

test("covers hyphen ranges, x-ranges, and || unions", () => {
  assert.equal(covers("1.2.3 - 2.3.4", "2.0.0"), true);
  assert.equal(covers("1.2.3 - 2.3.4", "2.3.4"), true);
  assert.equal(covers("1.2.3 - 2.3.4", "1.5.0 - 2.0.0"), true);
  assert.equal(covers("1.2.3 - 2.3.4", "2.3.5"), false);
  assert.equal(covers("1.2.3 - 2.3.4", "1.0.0 - 2.0.0"), false);
  assert.equal(covers("1.2.3 - 2.3.4", "1.2.3 - 2"), false);
  assert.equal(covers("1.x", "1.2.*"), true);
  assert.equal(covers("1.x", "1.9.0"), true);
  assert.equal(covers("1.2.*", "1.2.9"), true);
  assert.equal(covers("1.2.*", "1.3.0"), false);
  assert.equal(covers("1.2.*", "^1.2.3"), false);
  assert.equal(covers("1.x", "2.0.0"), false);
  assert.equal(covers("^1.2 || ^3.0", "1.4.0"), true);
  assert.equal(covers("^1.2 || ^3.0", "3.1.0"), true);
  assert.equal(covers("^1.2 || ^3.0", "1.4.0 || 3.2.0"), true);
  assert.equal(covers("^1.2 || ^3.0", "1.4.0 || 2.0.0"), false);
  assert.equal(covers("^1.2 || ^3.0", "2.0.0"), false);
  assert.equal(covers("1.x || 2.x", "2.1.0 - 2.4.0"), true);
  assert.equal(covers("1.x || 2.x", "1.2.* || 2.0.1"), true);
  assert.equal(covers("1.x || 2.x", "3.0.0"), false);
});

test("covers rejects specs that are not semver ranges", () => {
  assert.throws(() => covers("^1.2", "latest"), /invalid range/);
  assert.throws(() => covers("^1.2", "file:../local"), /invalid range/);
  assert.throws(() => covers("^1.2", "workspace:*"), /invalid range/);
  assert.throws(() => covers("^1.2", "git+https://example.com/pkg.git"), /invalid range/);
  assert.throws(() => covers("not a range", "1.2.3"), /invalid range/);
});

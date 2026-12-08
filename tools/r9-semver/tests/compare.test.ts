import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, eq, gt, gte, lt, lte, neq, parse } from "../src/index.ts";

test("compare orders major, then minor, then patch", () => {
  assert.equal(compare("2.0.0", "1.9.9"), 1);
  assert.equal(compare("1.3.0", "1.2.9"), 1);
  assert.equal(compare("1.2.4", "1.2.3"), 1);
  assert.equal(compare("1.2.3", "1.2.4"), -1);
  assert.equal(compare("1.0.0-alpha", "0.9.9"), 1);
  assert.equal(compare(parse("1.2.3")!, "1.2.4"), -1);
});

test("compare treats equal precedence as zero", () => {
  assert.equal(compare("1.2.3", "1.2.3"), 0);
  assert.equal(compare("v1.2.3", "1.2.3"), 0);
  assert.equal(compare("  1.2.3  ", "1.2.3"), 0);
  assert.equal(compare("1.2.3-rc.1", "1.2.3-rc.1"), 0);
  assert.equal(compare(parse("1.2.3")!, "v1.2.3"), 0);
});

test("compare ignores build metadata", () => {
  assert.equal(compare("1.2.3+a", "1.2.3+b"), 0);
  assert.equal(compare("1.0.0-alpha+001", "1.0.0-alpha+20130313144700"), 0);
  assert.equal(compare("1.0.0+20130313144700", "1.0.0"), 0);
  assert.equal(eq("1.2.3+sha", "v1.2.3"), true);
});

test("compare ranks a prerelease below its release", () => {
  assert.equal(compare("1.0.0-rc.1", "1.0.0"), -1);
  assert.equal(compare("1.0.0", "1.0.0-0"), 1);
  assert.equal(compare("1.0.0-alpha.1", "1.0.0"), -1);
  assert.equal(lt("1.0.0-rc.1", "1.0.0"), true);
  assert.equal(gt("1.0.0", "1.0.0-rc.1"), true);
});

test("compare orders numeric prerelease identifiers numerically", () => {
  assert.equal(compare("1.0.0-beta.2", "1.0.0-beta.11"), -1);
  assert.equal(compare("1.0.0-beta.11", "1.0.0-beta.2"), 1);
  assert.equal(compare("1.0.0-2", "1.0.0-10"), -1);
  assert.equal(compare("1.0.0-beta.2", "1.0.0-beta.2"), 0);
});

test("compare ranks numeric identifiers below alphanumeric ones", () => {
  assert.equal(compare("1.0.0-1", "1.0.0-a"), -1);
  assert.equal(compare("1.0.0-alpha", "1.0.0-beta"), -1);
  assert.equal(compare("1.0.0-Alpha", "1.0.0-alpha"), -1);
  assert.equal(compare("1.0.0-alpha.1", "1.0.0-alpha.beta"), -1);
});

test("compare ranks a longer matching prerelease higher", () => {
  assert.equal(compare("1.0.0-rc.1", "1.0.0-rc.1.0"), -1);
  assert.equal(compare("1.0.0-rc.1.0", "1.0.0-rc.1"), 1);
  assert.equal(compare("1.0.0-rc.1.0", "1.0.0-rc.1.0.1"), -1);
  assert.equal(compare("1.0.0-alpha", "1.0.0-alpha.1"), -1);
});

test("compare follows the SemVer precedence chain", () => {
  const chain = [
    "1.0.0-alpha",
    "1.0.0-alpha.1",
    "1.0.0-alpha.beta",
    "1.0.0-beta",
    "1.0.0-beta.2",
    "1.0.0-beta.11",
    "1.0.0-rc.1",
    "1.0.0",
  ];
  for (let i = 0; i < chain.length; i++) {
    for (let j = i + 1; j < chain.length; j++) {
      assert.equal(compare(chain[i], chain[j]), -1, `${chain[i]} < ${chain[j]}`);
      assert.equal(compare(chain[j], chain[i]), 1, `${chain[j]} > ${chain[i]}`);
    }
  }
});

test("relational helpers follow compare", () => {
  assert.equal(eq("1.2.3", "1.2.3"), true);
  assert.equal(eq("1.2.3", "1.2.4"), false);
  assert.equal(neq("1.2.3", "1.2.4"), true);
  assert.equal(neq("1.2.3+a", "1.2.3"), false);
  assert.equal(gt("1.2.4", "1.2.3"), true);
  assert.equal(gt("1.2.3", "1.2.3"), false);
  assert.equal(gte("1.2.3", "1.2.3"), true);
  assert.equal(gte("1.2.2", "1.2.3"), false);
  assert.equal(lt("1.0.0-alpha", "1.0.0"), true);
  assert.equal(lt("1.2.3", "1.2.3"), false);
  assert.equal(lte("1.2.3", "1.2.3"), true);
  assert.equal(lte("1.2.4", "1.2.3"), false);
});

test("compare throws on invalid versions", () => {
  assert.throws(() => compare("1.2", "1.2.0"), /invalid semver: 1\.2/);
  assert.throws(() => compare("1.2.0", "01.2.0"), /invalid semver/);
  assert.throws(() => lt("1.2.3", "1.2.3-"), /invalid semver/);
  assert.throws(() => gt("nope", "1.0.0"), /invalid semver/);
});

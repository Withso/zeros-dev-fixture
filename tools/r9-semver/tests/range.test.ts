import assert from "node:assert/strict";
import { test } from "node:test";
import { parse, satisfies } from "../src/index.ts";

test("satisfies matches an exact version", () => {
  assert.equal(satisfies("1.2.3", "1.2.3"), true);
  assert.equal(satisfies("1.2.4", "1.2.3"), false);
  assert.equal(satisfies("v1.2.3", "=v1.2.3"), true);
  assert.equal(satisfies("1.2.3+b", "1.2.3+a"), true);
  assert.equal(satisfies("1.2.3-rc.1", "1.2.3"), false);
  assert.equal(satisfies("1.2.3-rc.1", "1.2.3-rc.1"), true);
  assert.equal(satisfies("1.2.3-rc.1", "1.2.3-rc.1+build"), true);
  assert.equal(satisfies("  1.2.3  ", "  1.2.3  "), true);
  assert.equal(satisfies(parse("1.2.3")!, "1.2.3"), true);
});

test("caret ^1.2.3 allows compatible minor and patch updates", () => {
  assert.equal(satisfies("1.2.3", "^1.2.3"), true);
  assert.equal(satisfies("1.2.4", "^1.2.3"), true);
  assert.equal(satisfies("1.9.0", "^1.2.3"), true);
  assert.equal(satisfies("1.4.0", "^v1.2.3"), true);
  assert.equal(satisfies("1.2.2", "^1.2.3"), false);
  assert.equal(satisfies("2.0.0", "^1.2.3"), false);
  assert.equal(satisfies("2.0.0-rc.1", "^1.2.3"), false);
  assert.equal(satisfies("1.2.3-beta", "^1.2.3"), false);
  assert.equal(satisfies("1.2.3+build", "^1.2.3"), true);
});

test("caret ^1.2 and ^1 fill in the missing components", () => {
  assert.equal(satisfies("1.2.0", "^1.2"), true);
  assert.equal(satisfies("1.9.9", "^1.2"), true);
  assert.equal(satisfies("1.2.3+build", "^1.2"), true);
  assert.equal(satisfies("1.1.9", "^1.2"), false);
  assert.equal(satisfies("2.0.0", "^1.2"), false);
  assert.equal(satisfies("2.0.0-rc.1", "^1.2"), false);
  assert.equal(satisfies("1.0.0", "^1"), true);
  assert.equal(satisfies("1.99.0", "^1"), true);
  assert.equal(satisfies("2.0.0", "^1"), false);
  assert.equal(satisfies("0.9.9", "^1"), false);
  assert.equal(satisfies("1.4.0", "^1.2.x"), true);
  assert.equal(satisfies("1.1.0", "^1.2.x"), false);
});

test("caret on 0.y.z only advances the left-most non-zero component", () => {
  assert.equal(satisfies("0.2.3", "^0.2.3"), true);
  assert.equal(satisfies("0.2.9", "^0.2.3"), true);
  assert.equal(satisfies("0.3.0", "^0.2.3"), false);
  assert.equal(satisfies("0.2.2", "^0.2.3"), false);
  assert.equal(satisfies("0.2.0", "^0.2"), true);
  assert.equal(satisfies("0.2.9", "^0.2"), true);
  assert.equal(satisfies("0.3.0", "^0.2"), false);
  assert.equal(satisfies("0.0.3", "^0.0.3"), true);
  assert.equal(satisfies("0.0.4", "^0.0.3"), false);
  assert.equal(satisfies("0.0.9", "^0.0"), true);
  assert.equal(satisfies("0.1.0", "^0.0"), false);
  assert.equal(satisfies("0.9.0", "^0"), true);
  assert.equal(satisfies("1.0.0", "^0"), false);
});

test("tilde ~1.2.3 allows patch updates only", () => {
  assert.equal(satisfies("1.2.3", "~1.2.3"), true);
  assert.equal(satisfies("1.2.99", "~1.2.3"), true);
  assert.equal(satisfies("1.2.2", "~1.2.3"), false);
  assert.equal(satisfies("1.3.0", "~1.2.3"), false);
  assert.equal(satisfies("1.3.0-rc.1", "~1.2.3"), false);
  assert.equal(satisfies("1.2.4-0", "~1.2.3"), false);
  assert.equal(satisfies("0.0.4", "~0.0.3"), true);
  assert.equal(satisfies("0.1.0", "~0.0.3"), false);
});

test("tilde ~1.2 and ~1 widen the omitted component", () => {
  assert.equal(satisfies("1.2.0", "~1.2"), true);
  assert.equal(satisfies("1.2.9", "~1.2"), true);
  assert.equal(satisfies("1.2.3", "~1.2.x"), true);
  assert.equal(satisfies("1.1.9", "~1.2"), false);
  assert.equal(satisfies("1.3.0", "~1.2"), false);
  assert.equal(satisfies("1.0.0", "~1"), true);
  assert.equal(satisfies("1.9.9", "~1"), true);
  assert.equal(satisfies("2.0.0", "~1"), false);
  assert.equal(satisfies("0.9.9", "~1"), false);
  assert.equal(satisfies("1.2.3-beta.2", "~1.2.3-beta.1"), true);
});

test("satisfies honors primitive comparators", () => {
  assert.equal(satisfies("1.2.3", ">=1.2.3"), true);
  assert.equal(satisfies("1.2.4", ">=1.2.3"), true);
  assert.equal(satisfies("1.2.2", ">=1.2.3"), false);
  assert.equal(satisfies("1.2.3", ">1.2.3"), false);
  assert.equal(satisfies("1.2.4", "> 1.2.3"), true);
  assert.equal(satisfies("1.2.3", "<=1.2.3"), true);
  assert.equal(satisfies("1.2.4", "<=1.2.3"), false);
  assert.equal(satisfies("1.2.3", "<1.2.3"), false);
  assert.equal(satisfies("1.2.2", "<1.2.3"), true);
  assert.equal(satisfies("1.2.3", "=1.2.3"), true);
  assert.equal(satisfies("1.2.4", "=1.2.3"), false);
  assert.equal(satisfies("1.0.0", "<1.0.0-0"), false);
  assert.equal(satisfies("1.2.4-0", ">1.2.3"), false);
});

test("satisfies intersects comparators and unions alternatives", () => {
  assert.equal(satisfies("1.4.0", ">=1.2.0 <1.5.0"), true);
  assert.equal(satisfies("1.5.0", ">=1.2.0 <1.5.0"), false);
  assert.equal(satisfies("1.1.9", ">=1.2.0 <1.5.0"), false);
  assert.equal(satisfies("1.2.3", "1.2.3 || 2.0.0"), true);
  assert.equal(satisfies("2.0.0", "1.2.3 || 2.0.0"), true);
  assert.equal(satisfies("1.2.4", "1.2.3 || 2.0.0"), false);
  assert.equal(satisfies("1.0.5", ">=1.0.0 <1.1.0 || >=2.0.0 <2.1.0"), true);
  assert.equal(satisfies("2.0.1", ">=1.0.0 <1.1.0 || >=2.0.0 <2.1.0"), true);
  assert.equal(satisfies("1.2.0", ">=1.0.0 <1.1.0 || >=2.0.0 <2.1.0"), false);
  assert.equal(satisfies("2.0.0", "^1.2 || ^2.0"), true);
  assert.equal(satisfies("1.8.0", "^1.2 || ^2.0"), true);
  assert.equal(satisfies("3.0.0", "^1.2 || ^2.0"), false);
});

test("hyphen ranges include both ends", () => {
  assert.equal(satisfies("1.2.3", "1.2.3 - 2.3.4"), true);
  assert.equal(satisfies("2.0.0", "1.2.3 - 2.3.4"), true);
  assert.equal(satisfies("2.3.4", "1.2.3 - 2.3.4"), true);
  assert.equal(satisfies("1.2.2", "1.2.3 - 2.3.4"), false);
  assert.equal(satisfies("2.3.5", "1.2.3 - 2.3.4"), false);
  assert.equal(satisfies("2.3.4-rc.1", "1.2.3 - 2.3.4"), false);
  assert.equal(satisfies("1.2.0", "1.2 - 2.3.4"), true);
  assert.equal(satisfies("1.1.9", "1.2 - 2.3.4"), false);
  assert.equal(satisfies("2.3.9", "1.2.3 - 2.3"), true);
  assert.equal(satisfies("2.4.0", "1.2.3 - 2.3"), false);
  assert.equal(satisfies("2.9.0", "1.2.3 - 2"), true);
  assert.equal(satisfies("3.0.0", "1.2.3 - 2"), false);
  assert.equal(satisfies("1.5.0", "v1.2.3 - v2.0.0"), true);
  assert.equal(satisfies("1.2.3-alpha.1", "1.2.3-alpha - 1.2.3-beta"), true);
  assert.equal(satisfies("1.2.3-beta", "1.2.3-alpha - 1.2.3-beta"), true);
  assert.equal(satisfies("1.2.3-beta.1", "1.2.3-alpha - 1.2.3-beta"), false);
  assert.equal(satisfies("1.2.3", "1.2.3-alpha - 1.2.3-beta"), false);
  assert.equal(satisfies("1.4.9", "1.2.x - 1.4.x"), true);
  assert.equal(satisfies("1.5.0", "1.2.x - 1.4.x"), false);
  assert.equal(satisfies("4.1.0", "1.2.3 - 2.3.4 || 4.0.0 - 4.2.0"), true);
  assert.equal(satisfies("3.0.0", "1.2.3 - 2.3.4 || 4.0.0 - 4.2.0"), false);
  assert.equal(satisfies("2.0.0", "1.2.3-2.3.4"), false);
  assert.equal(satisfies("1.2.3-2.3.4", "1.2.3-2.3.4"), true);
  assert.throws(() => satisfies("1.2.3", "1.2.3 -"), /invalid range/);
  assert.throws(() => satisfies("1.2.3", "1.2.3 - latest"), /invalid range/);
});

test("partial versions and wildcards match a component", () => {
  assert.equal(satisfies("1.2.0", "1.2"), true);
  assert.equal(satisfies("1.2.9", "1.2.x"), true);
  assert.equal(satisfies("1.2.9", "1.2.X"), true);
  assert.equal(satisfies("1.2.9", "1.2.*"), true);
  assert.equal(satisfies("1.3.0", "1.2"), false);
  assert.equal(satisfies("1.1.9", "1.2"), false);
  assert.equal(satisfies("1.0.0", "1"), true);
  assert.equal(satisfies("1.99.0", "1.x"), true);
  assert.equal(satisfies("2.0.0", "1"), false);
  assert.equal(satisfies("0.0.0", "*"), true);
  assert.equal(satisfies("9.9.9", "x"), true);
  assert.equal(satisfies("9.9.9", "X.X.*"), true);
  assert.equal(satisfies("1.2.0-rc.1", "1.2"), false);
});

test("prereleases match only when the range names that tuple", () => {
  assert.equal(satisfies("1.2.3-beta.1", "^1.2.3"), false);
  assert.equal(satisfies("1.2.3-beta.1", ">=1.0.0"), false);
  assert.equal(satisfies("1.2.3-beta.1", "*"), false);
  assert.equal(satisfies("1.2.3-beta.1", "1.2"), false);
  assert.equal(satisfies("1.2.3-beta.1", "~1.2.3"), false);
  assert.equal(satisfies("1.2.3", "^1.2.3"), true);
  assert.equal(satisfies("1.2.3-beta", "^1.2.3-beta"), true);
  assert.equal(satisfies("1.2.3-beta.1", "^1.2.3-beta"), true);
  assert.equal(satisfies("1.2.3-beta.1", "^1.2.3-beta.1"), true);
  assert.equal(satisfies("1.2.3-alpha", "^1.2.3-beta"), false);
  assert.equal(satisfies("1.2.3-beta", "^1.2.3-beta.1"), false);
  assert.equal(satisfies("1.2.4", "^1.2.3-beta"), true);
  assert.equal(satisfies("1.2.3", "^1.2.3-beta"), true);
  assert.equal(satisfies("1.2.4-alpha", "^1.2.3-beta"), false);
  assert.equal(satisfies("1.2.3-beta.1", "1.2.3-beta.1"), true);
  assert.equal(satisfies("1.2.3-beta.2", "1.2.3-beta.1"), false);
  assert.equal(satisfies("1.2.3-beta.1", ">1.2.3-beta"), true);
  assert.equal(satisfies("1.2.4-alpha", ">1.2.3-beta"), false);
});

test("invalid versions fail and invalid ranges throw", () => {
  assert.equal(satisfies("nope", "^1.0.0"), false);
  assert.equal(satisfies("1.2", "1.2.0"), false);
  assert.equal(satisfies("01.2.3", "^1.0.0"), false);
  assert.throws(() => satisfies("1.2.3", ""), /invalid range/);
  assert.throws(() => satisfies("1.2.3", "   "), /invalid range/);
  assert.throws(() => satisfies("1.2.3", "not-a-range"), /invalid range/);
  assert.throws(() => satisfies("1.2.3", "1.2.3 ||"), /invalid range/);
  assert.throws(() => satisfies("1.2.3", "|| 1.2.3"), /invalid range/);
  assert.throws(() => satisfies("1.2.3", ">1.2"), /invalid range/);
  assert.throws(() => satisfies("1.2.3", ">=1.2.x"), /invalid range/);
  assert.throws(() => satisfies("1.2.3", "1.2.03"), /invalid range/);
  assert.throws(() => satisfies("1.2.3", "*.2"), /invalid range/);
  assert.throws(() => satisfies("1.2.3", "1.x.2"), /invalid range/);
});

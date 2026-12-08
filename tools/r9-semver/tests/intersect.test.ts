import assert from "node:assert/strict";
import { test } from "node:test";
import { intersectRanges, satisfies } from "../src/index.ts";

test("intersectRanges keeps only versions both ranges accept", () => {
  assert.equal(intersectRanges("^1.2", "~1.5.1"), ">=1.5.1 <1.6.0-0");
  assert.equal(intersectRanges("~1.5.1", "^1.2"), ">=1.5.1 <1.6.0-0");
  assert.equal(intersectRanges("^1.0.0", "1.2.3"), "1.2.3");
  assert.equal(intersectRanges("*", "1.x"), ">=1.0.0 <2.0.0-0");
  assert.equal(intersectRanges("*", "*"), "*");
  assert.equal(intersectRanges("1.2.3 - 2.3.4", "^2.0.0"), ">=2.0.0 <=2.3.4");
  assert.equal(intersectRanges(">1.2.3", "<=1.2.4"), ">1.2.3 <=1.2.4");
  assert.equal(
    intersectRanges("1.x || 2.x", ">=1.5.0 <2.1.0"),
    ">=1.5.0 <2.0.0-0 || >=2.0.0 <2.1.0",
  );
  assert.equal(intersectRanges("^1.2.3-beta", ">=1.2.3"), ">=1.2.3 <2.0.0-0");
  assert.equal(intersectRanges("^1.0.0", "^2.0.0"), null);
  assert.equal(intersectRanges("1.2.3", "^2.0.0"), null);
  assert.equal(intersectRanges("^1.0.0", ">=2.0.0"), null);
});

test("a version satisfies the intersection exactly when it satisfies both ranges", () => {
  const left = "^1.2";
  const right = "~1.5.1";
  const overlap = intersectRanges(left, right);
  assert.ok(overlap);
  for (const version of ["1.4.0", "1.5.1", "1.5.9", "1.6.0", "2.0.0"]) {
    assert.equal(
      satisfies(version, overlap),
      satisfies(version, left) && satisfies(version, right),
      version,
    );
  }
});

test("intersectRanges rejects a range that is not semver", () => {
  assert.throws(() => intersectRanges("^1.2", "latest"), /invalid range/);
  assert.throws(() => intersectRanges("1.2.3 -", "^1.0.0"), /invalid range/);
});

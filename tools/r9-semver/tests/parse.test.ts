import assert from "node:assert/strict";
import { test } from "node:test";
import { format, parse, valid } from "../src/index.ts";

test("parse reads major, minor, and patch", () => {
  assert.deepEqual(parse("1.2.3"), {
    major: 1,
    minor: 2,
    patch: 3,
    prerelease: [],
    build: [],
  });
  assert.deepEqual(parse("0.0.0"), {
    major: 0,
    minor: 0,
    patch: 0,
    prerelease: [],
    build: [],
  });
  assert.equal(valid("1.2.3"), true);
});

test("parse accepts a leading v and surrounding whitespace", () => {
  assert.deepEqual(parse("  v1.2.3  "), {
    major: 1,
    minor: 2,
    patch: 3,
    prerelease: [],
    build: [],
  });
  assert.equal(parse("V1.2.3"), null);
  assert.equal(valid("v1.2.3"), true);
  assert.equal(parse("v 1.2.3"), null);
});

test("parse splits prerelease identifiers", () => {
  assert.deepEqual(parse("1.2.3-alpha.1.beta")?.prerelease, ["alpha", 1, "beta"]);
  assert.deepEqual(parse("1.0.0-0")?.prerelease, [0]);
  assert.deepEqual(parse("1.2.3-alpha-1")?.prerelease, ["alpha-1"]);
  assert.deepEqual(parse("1.2.3-01a")?.prerelease, ["01a"]);
  assert.deepEqual(parse("1.0.0-9007199254740991")?.prerelease, [9007199254740991]);
});

test("parse keeps build metadata as strings", () => {
  assert.deepEqual(parse("1.2.3+001.sha")?.build, ["001", "sha"]);
  assert.deepEqual(parse("1.2.3+001.sha")?.prerelease, []);
  assert.equal(valid("1.2.3+001"), true);
  assert.equal(parse("1.2.3+build."), null);
});

test("parse reads prerelease and build together", () => {
  assert.deepEqual(parse("1.2.3-rc.1+exp.sha.5114f85"), {
    major: 1,
    minor: 2,
    patch: 3,
    prerelease: ["rc", 1],
    build: ["exp", "sha", "5114f85"],
  });
});

test("format writes the canonical version", () => {
  const parsed = parse("v1.2.3-alpha.1+BUILD.5");
  assert.ok(parsed);
  assert.equal(format(parsed), "1.2.3-alpha.1+BUILD.5");
  assert.equal(format(parse("1.2.3")!), "1.2.3");
  assert.equal(format(parse("1.0.0-0")!), "1.0.0-0");
});

test("parse rejects incomplete versions", () => {
  for (const bad of ["1", "1.2", "1.2.", ".1.2.3", "1.2.3.4", "v", "v1.2", "1.2 .3"]) {
    assert.equal(parse(bad), null, bad);
    assert.equal(valid(bad), false, bad);
  }
});

test("parse rejects leading zeros and unsafe integers", () => {
  for (const bad of ["01.2.3", "1.02.3", "1.2.03", "9007199254740992.0.0", "1.0.0-9007199254740992"]) {
    assert.equal(parse(bad), null, bad);
  }
  assert.ok(parse("9007199254740991.0.0"));
});

test("parse rejects empty and non-versions", () => {
  for (const bad of ["", "   ", "a.b.c", "hello", "1.2.3-", "1.2.3+", "-1.2.3"]) {
    assert.equal(parse(bad), null, JSON.stringify(bad));
    assert.equal(valid(bad), false, JSON.stringify(bad));
  }
});

test("parse rejects illegal prerelease identifiers", () => {
  for (const bad of ["1.2.3-01", "1.2.3-alpha.01", "1.2.3-a..b", "1.2.3-α", "1.2.3-.", "1.2.3-rc."]) {
    assert.equal(parse(bad), null, bad);
    assert.equal(valid(bad), false, bad);
  }
});

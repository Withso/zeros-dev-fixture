import assert from "node:assert/strict";
import { test } from "node:test";
import { suggestRange } from "../src/suggest.ts";

test("suggestRange widens an exact version only as far as the newest release requires", () => {
  assert.equal(suggestRange("1.2.3", ["1.2.3", "1.2.5"], "*"), "~1.2.3");
  assert.equal(suggestRange("1.2.3", ["1.2.5", "1.3.0"], "*"), "^1.2.3");
  assert.equal(suggestRange("0.0.3", ["0.0.4"], "*"), "~0.0.3");
  assert.equal(suggestRange("0.2.3", ["0.2.5"], "*"), "~0.2.3");
});

test("suggestRange keeps a tilde inside the same minor and uses caret past it", () => {
  assert.equal(suggestRange("~1.2.3", ["1.2.8"], "^1.0.0"), null);
  assert.equal(suggestRange("~1.2.3", ["1.2.3", "1.4.0", "2.0.0"], "*"), "^1.2.3");
  assert.equal(suggestRange("~0.2.3", ["0.2.9"], "*"), null);
  assert.equal(suggestRange("~0.2.3", ["0.2.9", "0.3.1"], "*"), "0.3.1");
});

test("suggestRange pins the same major when no caret or tilde can keep the old versions", () => {
  assert.equal(suggestRange("0.2.3", ["0.3.1"], "*"), "0.3.1");
  assert.equal(suggestRange("1.2.3", ["1.2.3", "2.0.0"], "*"), null);
  assert.equal(suggestRange("^1.2.3", ["2.0.0", "2.1.0"], "*"), null);
  assert.equal(suggestRange("^1.2.3", ["1.8.0", "2.0.0"], "*"), null);
});

test("suggestRange narrows a declaration that violates the policy", () => {
  assert.equal(suggestRange("^1.0.0", ["1.2.0", "1.8.0", "2.0.0"], "^1.5.0"), "1.8.0");
  assert.equal(suggestRange("*", ["1.4.0", "1.9.0", "2.0.0"], "^1.2"), "1.9.0");
  assert.equal(suggestRange("file:../local", ["1.4.0", "1.9.0", "2.0.0"], "^1.2"), "1.9.0");
  assert.equal(suggestRange("file:../local", ["1.4.0", "2.0.0"], "*"), "2.0.0");
  assert.equal(suggestRange("file:../local", ["2.0.0"], "^1.2"), null);
  assert.equal(suggestRange(">=1.0.0", ["1.4.0", "1.6.0"], "^1.5.0"), "1.6.0");
});

test("suggestRange rejects an invalid policy or version", () => {
  assert.throws(() => suggestRange("1.2.3", ["1.2.4"], "1.2.3 ||"), /invalid range/);
  assert.throws(() => suggestRange("1.2.3", ["1.2"], "*"), /invalid semver/);
});

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { countBytes, countText, sumCounts } from "../src/count.ts";

describe("text counts", () => {
  test("counts newlines, words, and characters", () => {
    assert.deepEqual(countText(""), { lines: 0, words: 0, chars: 0 });
    assert.deepEqual(countText("hello"), { lines: 0, words: 1, chars: 5 });
    assert.deepEqual(countText("hello\n"), { lines: 1, words: 1, chars: 6 });
    assert.deepEqual(countText("alpha beta\ngamma\n"), { lines: 2, words: 3, chars: 17 });
    assert.deepEqual(countText("a  b\tc\n"), { lines: 1, words: 3, chars: 7 });
    assert.deepEqual(countText("\n\n"), { lines: 2, words: 0, chars: 2 });
    assert.deepEqual(countText("a\r\nb\r\n"), { lines: 2, words: 2, chars: 6 });
    assert.deepEqual(countText("a\rb"), { lines: 0, words: 2, chars: 3 });
    assert.deepEqual(countText("a\fb"), { lines: 0, words: 2, chars: 3 });
  });

  test("counts Unicode code points and splits on Unicode whitespace", () => {
    assert.deepEqual(countText("\u{1F600}"), { lines: 0, words: 1, chars: 1 });
    assert.deepEqual(countText("caf\u00e9"), { lines: 0, words: 1, chars: 4 });
    assert.deepEqual(countText("cafe\u0301"), { lines: 0, words: 1, chars: 5 });
    assert.deepEqual(countText("a\u00a0b"), { lines: 0, words: 2, chars: 3 });
    assert.deepEqual(countText("a\u3000b"), { lines: 0, words: 2, chars: 3 });
    assert.deepEqual(countText("one\u2028two"), { lines: 0, words: 2, chars: 7 });
    assert.deepEqual(countText("a\u2029b"), { lines: 0, words: 2, chars: 3 });
    assert.deepEqual(countText("\uFEFFhello"), { lines: 0, words: 1, chars: 6 });
    assert.deepEqual(countText(" \t\n"), { lines: 1, words: 0, chars: 3 });
    assert.deepEqual(countText("a\0b"), { lines: 0, words: 1, chars: 3 });
  });

  test("keeps punctuation inside a word", () => {
    assert.deepEqual(countText("..."), { lines: 0, words: 1, chars: 3 });
    assert.deepEqual(countText("don't stop."), { lines: 0, words: 2, chars: 11 });
    assert.deepEqual(countText("a,b c-d"), { lines: 0, words: 2, chars: 7 });
    assert.deepEqual(countText("a\u2014b"), { lines: 0, words: 1, chars: 3 });
  });

  test("counts UTF-8 bytes apart from code points", () => {
    assert.equal(countBytes(""), 0);
    assert.equal(countBytes("hello\n"), 6);
    assert.equal(countBytes("\u{1F600}"), 4);
    assert.equal(countBytes("caf\u00e9"), 5);
    assert.equal(countBytes("cafe\u0301"), 6);
    assert.equal(countBytes("a\0b"), 3);
    assert.throws(() => countBytes(1 as unknown as string), TypeError);
  });

  test("sums counts without joining words across texts", () => {
    assert.deepEqual(sumCounts([]), { lines: 0, words: 0, chars: 0 });
    const left = countText("ab");
    const right = countText("cd");
    assert.deepEqual(left, { lines: 0, words: 1, chars: 2 });
    assert.deepEqual(sumCounts([left, right]), { lines: 0, words: 2, chars: 4 });
    assert.deepEqual(sumCounts([countText("a\n"), countText("b c"), countText("")]), {
      lines: 1,
      words: 3,
      chars: 5,
    });
  });
});

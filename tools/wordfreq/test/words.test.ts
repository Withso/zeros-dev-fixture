import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  countFrequencies,
  formatFrequencies,
  formatFrequenciesJson,
  parseStopwordList,
  tokenize,
} from "../src/words.ts";

describe("tokenize", () => {
  test("splits on punctuation, digits, and hyphens", () => {
    assert.deepEqual(tokenize("Hello,   world!!\nstate-of-the-art area51 R2-D2"), [
      "Hello",
      "world",
      "state",
      "of",
      "the",
      "art",
      "area",
      "R",
      "D",
    ]);
  });

  test("keeps apostrophes that sit between letters", () => {
    assert.deepEqual(tokenize("Don't rock'n'roll or cats' tails"), [
      "Don't",
      "rock'n'roll",
      "or",
      "cats",
      "tails",
    ]);
    assert.deepEqual(tokenize("don\u2019t O\u02BCBrien"), ["don\u2019t", "O\u02BCBrien"]);
    assert.deepEqual(tokenize("rock''n"), ["rock", "n"]);
  });

  test("keeps unicode letters and combining marks", () => {
    assert.deepEqual(tokenize("Café naïve λόγος"), ["Café", "naïve", "λόγος"]);
    assert.deepEqual(tokenize("cafe\u0301"), ["cafe\u0301"]);
    assert.deepEqual(tokenize(""), []);
    assert.deepEqual(tokenize("123 --- \u0301"), []);
  });
});

describe("parseStopwordList", () => {
  test("skips comments, blanks, a leading BOM, and punctuation", () => {
    const text = "\uFEFF# comment\r\n\r\n  the  \r\nThe,\r\n#\r\na an\r\n";
    assert.deepEqual(parseStopwordList(text), ["the", "The", "a", "an"]);
  });
});

describe("countFrequencies", () => {
  test("counts tokens and orders ties by the word", () => {
    assert.deepEqual(countFrequencies(["b a B A"]), [
      { word: "A", count: 1 },
      { word: "B", count: 1 },
      { word: "a", count: 1 },
      { word: "b", count: 1 },
    ]);
  });

  test("folds case when ignoreCase is set", () => {
    assert.deepEqual(countFrequencies(["The THE café CAFÉ"], { ignoreCase: true }), [
      { word: "café", count: 2 },
      { word: "the", count: 2 },
    ]);
  });

  test("drops stopwords before applying --top", () => {
    assert.deepEqual(
      countFrequencies(["the the the cat dog"], { stopwords: ["the"], top: 1 }),
      [{ word: "cat", count: 1 }],
    );
    assert.deepEqual(
      countFrequencies(["The the CAT cat"], {
        ignoreCase: true,
        stopwords: ["THE"],
        top: 1,
      }),
      [{ word: "cat", count: 2 }],
    );
  });

  test("does not treat a stopword as a prefix", () => {
    const stopwords = parseStopwordList("# note\nThe,\nit\n");
    assert.deepEqual(
      countFrequencies(["The cat, the dog. It's it."], {
        ignoreCase: true,
        stopwords,
      }),
      [
        { word: "cat", count: 1 },
        { word: "dog", count: 1 },
        { word: "it's", count: 1 },
      ],
    );
  });

  test("counts each text separately", () => {
    assert.deepEqual(countFrequencies(["black", "bird"]), [
      { word: "bird", count: 1 },
      { word: "black", count: 1 },
    ]);
  });

  test("honors a top limit of zero and a limit past the end", () => {
    assert.deepEqual(countFrequencies(["aa bb"], { top: 0 }), []);
    assert.deepEqual(countFrequencies(["aa"], { top: 5 }), [{ word: "aa", count: 1 }]);
    assert.deepEqual(countFrequencies(["...", "123"]), []);
  });

  test("rejects a top limit that is not a non-negative integer", () => {
    assert.throws(() => countFrequencies(["a"], { top: -1 }), RangeError);
    assert.throws(() => countFrequencies(["a"], { top: 1.5 }), RangeError);
  });

  test("drops words shorter than minLength before applying top", () => {
    assert.deepEqual(countFrequencies(["a a a cat dog"], { minLength: 3, top: 1 }), [
      { word: "cat", count: 1 },
    ]);
    assert.deepEqual(countFrequencies(["it's don't cat"], { minLength: 4 }), [
      { word: "don't", count: 1 },
      { word: "it's", count: 1 },
    ]);
    assert.deepEqual(countFrequencies(["Go go I"], { ignoreCase: true, minLength: 2 }), [
      { word: "go", count: 2 },
    ]);
  });

  test("counts graphemes, so a combining mark does not add length", () => {
    assert.deepEqual(countFrequencies(["café cafe\u0301"], { minLength: 4 }), [
      { word: "cafe\u0301", count: 1 },
      { word: "café", count: 1 },
    ]);
    assert.deepEqual(countFrequencies(["café cafe\u0301"], { minLength: 5 }), []);
  });

  test("minLength of 0 or 1 keeps every word", () => {
    assert.deepEqual(countFrequencies(["a"], { minLength: 0 }), [{ word: "a", count: 1 }]);
    assert.deepEqual(countFrequencies(["a"], { minLength: 1 }), [{ word: "a", count: 1 }]);
  });

  test("rejects a minLength that is not a non-negative integer", () => {
    assert.throws(() => countFrequencies(["a"], { minLength: -1 }), RangeError);
    assert.throws(() => countFrequencies(["a"], { minLength: 1.5 }), RangeError);
  });
});

describe("formatFrequencies", () => {
  test("prints word, tab, count, and a trailing newline", () => {
    assert.equal(
      formatFrequencies([
        { word: "cat", count: 2 },
        { word: "dog", count: 1 },
      ]),
      "cat\t2\ndog\t1\n",
    );
    assert.equal(formatFrequencies([]), "");
  });

  test("prints a JSON array with a trailing newline", () => {
    const rows = [
      { word: "cat", count: 2 },
      { word: "don't", count: 1 },
    ];
    assert.equal(formatFrequenciesJson(rows), `${JSON.stringify(rows, null, 2)}\n`);
    assert.equal(formatFrequenciesJson([]), "[]\n");
  });
});

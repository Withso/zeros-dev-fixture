import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  appendSummary,
  countFrequencies,
  countFrequencyReport,
  formatFrequencies,
  formatFrequenciesCsv,
  formatFrequenciesJson,
  formatSummary,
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
    assert.deepEqual(tokenize("don\u2019t O\u02BCBrien"), ["don't", "O'Brien"]);
    assert.deepEqual(tokenize("rock''n"), ["rock", "n"]);
  });

  test("keeps unicode letters and combining marks", () => {
    assert.deepEqual(tokenize("Café naïve λόγος"), ["Café", "naïve", "λόγος"]);
    assert.deepEqual(tokenize("cafe\u0301"), ["café"]);
    assert.deepEqual(tokenize(""), []);
    assert.deepEqual(tokenize("123 --- \u0301"), []);
  });
});

describe("parseStopwordList", () => {
  test("skips comments, blanks, a leading BOM, and punctuation", () => {
    const text = "\uFEFF# comment\r\n\r\n  the  \r\nThe,\r\n#\r\na an # two\r\ncat # dog\r\n";
    assert.deepEqual(parseStopwordList(text), ["the", "The", "a", "an", "cat"]);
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

  test("sorts by count or by word, then applies top", () => {
    assert.deepEqual(countFrequencies(["b b a B"]), [
      { word: "b", count: 2 },
      { word: "B", count: 1 },
      { word: "a", count: 1 },
    ]);
    assert.deepEqual(countFrequencies(["b b a B"], { sort: "alpha" }), [
      { word: "B", count: 1 },
      { word: "a", count: 1 },
      { word: "b", count: 2 },
    ]);
    assert.deepEqual(countFrequencies(["c c b a"], { sort: "alpha", top: 2 }), [
      { word: "a", count: 1 },
      { word: "b", count: 1 },
    ]);
    assert.deepEqual(countFrequencies(["c c b a"], { sort: "count", top: 2 }), [
      { word: "c", count: 2 },
      { word: "a", count: 1 },
    ]);
  });

  test("rejects an unknown sort", () => {
    assert.throws(
      () => countFrequencies(["a"], { sort: "freq" as "alpha" }),
      RangeError,
    );
  });

  test("counts consecutive phrases and keeps filters on each word", () => {
    assert.deepEqual(countFrequencies(["the cat sat on the mat"], { phrases: 2 }), [
      { word: "cat sat", count: 1 },
      { word: "on the", count: 1 },
      { word: "sat on", count: 1 },
      { word: "the cat", count: 1 },
      { word: "the mat", count: 1 },
    ]);
    assert.deepEqual(
      countFrequencies(["the cat sat on the mat"], {
        phrases: 2,
        ignoreCase: true,
        stopwords: ["The", "on"],
      }),
      [{ word: "cat sat", count: 1 }],
    );
    assert.deepEqual(countFrequencies(["cat on mat"], { phrases: 2, stopwords: ["on"] }), []);
    assert.deepEqual(countFrequencies(["one two three four"], { phrases: 3, sort: "alpha" }), [
      { word: "one two three", count: 1 },
      { word: "two three four", count: 1 },
    ]);
    assert.deepEqual(
      countFrequencies(["cats chase mice"], { phrases: 2, minLength: 4, top: 1, sort: "alpha" }),
      [{ word: "cats chase", count: 1 }],
    );
    assert.deepEqual(countFrequencies(["cat sat down"], { phrases: 2, minLength: 4 }), []);
    assert.deepEqual(countFrequencies(["Don't stop Don't stop"], { phrases: 2, ignoreCase: true }), [
      { word: "don't stop", count: 2 },
      { word: "stop don't", count: 1 },
    ]);
    assert.deepEqual(countFrequencies(["alpha beta"], { phrases: 1 }), countFrequencies(["alpha beta"]));
    assert.deepEqual(countFrequencies(["black", "bird"], { phrases: 2 }), []);
    assert.deepEqual(countFrequencies(["one two"], { phrases: 3 }), []);
  });

  test("reports totals before --top limits the table", () => {
    assert.deepEqual(countFrequencyReport(["cat cat dog"], { top: 1 }), {
      rows: [{ word: "cat", count: 2 }],
      totalWords: 3,
      uniqueWords: 2,
    });
    assert.deepEqual(
      countFrequencyReport(["a b a b"], { phrases: 2, stopwords: ["the"] }),
      {
        rows: [
          { word: "a b", count: 2 },
          { word: "b a", count: 1 },
        ],
        totalWords: 3,
        uniqueWords: 2,
      },
    );
  });

  test("rejects a phrase size that is not a positive integer", () => {
    assert.throws(() => countFrequencies(["a"], { phrases: 0 }), RangeError);
    assert.throws(() => countFrequencies(["a"], { phrases: -2 }), RangeError);
    assert.throws(() => countFrequencies(["a"], { phrases: 1.5 }), RangeError);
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

  test("merges apostrophe variants, composed characters, and final sigma", () => {
    assert.deepEqual(countFrequencies(["Don't don't Don’t"]), [
      { word: "Don't", count: 2 },
      { word: "don't", count: 1 },
    ]);
    assert.deepEqual(
      countFrequencies(["Don't don't Don’t"], { stopwords: ["Don’t"] }),
      [{ word: "don't", count: 1 }],
    );
    assert.deepEqual(countFrequencies(["Don’t don't"], { ignoreCase: true }), [
      { word: "don't", count: 2 },
    ]);
    assert.deepEqual(
      countFrequencies(["Café cafe\u0301"], { ignoreCase: true, stopwords: ["cafe\u0301"] }),
      [],
    );
    assert.deepEqual(countFrequencies(["Σ ς σ"], { ignoreCase: true }), [
      { word: "σ", count: 3 },
    ]);
  });

  test("counts graphemes after composition, so a combining mark does not add length", () => {
    assert.deepEqual(countFrequencies(["café cafe\u0301"], { minLength: 4 }), [
      { word: "café", count: 2 },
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

  test("rejects a stopword string so it is not counted letter by letter", () => {
    assert.throws(
      () => countFrequencies(["the"], { stopwords: "the" as unknown as readonly string[] }),
      TypeError,
    );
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

  test("prints CSV with a header and quotes special fields", () => {
    assert.equal(
      formatFrequenciesCsv([
        { word: "don't", count: 2 },
        { word: "a,b", count: 1 },
      ]),
      'word,count\ndon\'t,2\n"a,b",1\n',
    );
    assert.equal(
      formatFrequenciesCsv([
        { word: 'say "hi"', count: 1 },
        { word: "a\nb", count: 3 },
      ]),
      'word,count\n"say ""hi""",1\n"a\nb",3\n',
    );
    assert.equal(formatFrequenciesCsv([]), "word,count\n");
  });

  test("formats a summary and places it after a table", () => {
    const summary = formatSummary({ totalWords: 3, uniqueWords: 2, filesRead: 1 });
    assert.equal(summary, "total words: 3\nunique words: 2\nfiles read: 1\n");
    assert.equal(appendSummary("cat\t2\n", summary), "cat\t2\n\ntotal words: 3\nunique words: 2\nfiles read: 1\n");
    assert.equal(appendSummary("", summary), summary);
  });
});

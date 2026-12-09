import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { slugify } from "../src/slugify.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const run = (args: string[], input?: string) =>
  spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8" });

test("lowercases and hyphenates words", () => {
  assert.equal(slugify("Hello World"), "hello-world");
});

test("strips punctuation and collapses separators", () => {
  assert.equal(slugify("  Hello,   World!!  -- again "), "hello-world-again");
});

test("removes diacritics", () => {
  assert.equal(slugify("Crème Brûlée à la carte"), "creme-brulee-a-la-carte");
});

test("replaces ampersand with 'and'", () => {
  assert.equal(slugify("Salt & Pepper"), "salt-and-pepper");
});

test("supports a custom separator", () => {
  assert.equal(slugify("Foo Bar Baz", { separator: "_" }), "foo_bar_baz");
});

test("truncates to maxLength without a trailing separator", () => {
  assert.equal(slugify("hello world again", { maxLength: 6 }), "hello");
});

test("returns empty string for input with no slug characters", () => {
  assert.equal(slugify("!!! ??? ***"), "");
});

test("CLI slugifies args and stdin lines", () => {
  const a = run(["--sep", "_", "Hello", "World"]);
  assert.equal(a.status, 0);
  assert.equal(a.stdout, "hello_world\n");
  const b = run([], "First Line\nSecond Line\n");
  assert.equal(b.status, 0);
  assert.equal(b.stdout, "first-line\nsecond-line\n");
});

test("keepCase preserves original letter case", () => {
  assert.equal(slugify("Hello World & More", { keepCase: true }), "Hello-World-and-More");
});

test("keepCase still strips diacritics and punctuation", () => {
  assert.equal(slugify("  Crème, Brûlée! ", { keepCase: true }), "Creme-Brulee");
});

test("CLI --keep-case flag preserves case", () => {
  const r = run(["--keep-case", "--sep", "_", "My", "Title"]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "My_Title\n");
});

test("noAnd drops ampersands instead of spelling them out", () => {
  assert.equal(slugify("Salt & Pepper", { noAnd: true }), "salt-pepper");
});

test("noAnd handles ampersands with no surrounding spaces", () => {
  assert.equal(slugify("R&D&Q", { noAnd: true }), "r-d-q");
});

test("CLI --no-and flag drops ampersands", () => {
  const r = run(["--no-and", "Tom", "&", "Jerry"]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "tom-jerry\n");
});

test("stripStopwords removes common filler words, case-insensitively", () => {
  assert.equal(slugify("The Lord of the Rings & A Hobbit", { stripStopwords: true, keepCase: true }), "Lord-Rings-Hobbit");
});

test("stripStopwords keeps the words if all of them are stopwords", () => {
  assert.equal(slugify("To Be Or Not", { stripStopwords: true }), "be-not");
  assert.equal(slugify("Of The", { stripStopwords: true }), "of-the");
});

test("CLI --strip-stopwords flag removes filler words", () => {
  const r = run(["--strip-stopwords", "A", "Guide", "to", "the", "Galaxy"]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "guide-galaxy\n");
});

test("maxWords keeps only the first n words", () => {
  assert.equal(slugify("one two three four five", { maxWords: 3 }), "one-two-three");
  assert.equal(slugify("just two", { maxWords: 5 }), "just-two");
});

test("maxWords applies after stopwords and before maxLength", () => {
  assert.equal(slugify("The Art of War and Peace", { stripStopwords: true, maxWords: 2 }), "art-war");
  assert.equal(slugify("alpha beta gamma", { maxWords: 2, maxLength: 7 }), "alpha-b");
});

test("CLI --max-words flag limits words and rejects bad values", () => {
  const r = run(["--max-words", "2", "Hello", "Big", "World"]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "hello-big\n");
  const bad = run(["--max-words", "0", "x"]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--max-words requires a positive integer/);
});

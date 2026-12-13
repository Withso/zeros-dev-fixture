import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_END,
  DEFAULT_START,
  TocError,
  formatTocJson,
  headingPlainText,
  lintMarkdown,
  slugify,
  updateMarkdown,
  type Heading,
  type TocOptions,
  type UpdateResult,
} from "../src/toc.ts";

const fixtures = fileURLToPath(new URL("../fixtures/", import.meta.url));

function doc(rows: readonly string[], trailing = true): string {
  return rows.join("\n") + (trailing ? "\n" : "");
}

function expectUpdate(
  input: string,
  output: string,
  options?: Partial<TocOptions>,
): UpdateResult {
  const result = updateMarkdown(input, options);
  assert.equal(result.markdown, output);
  assert.equal(result.changed, input !== output);
  const again = updateMarkdown(result.markdown, options);
  assert.equal(again.markdown, output);
  assert.equal(again.changed, false);
  return result;
}

function labels(result: UpdateResult): Array<[number, string, string]> {
  return result.headings.map((heading) => [heading.level, heading.text, heading.slug]);
}

describe("JSON result", () => {
  test("prints one indented record per source", () => {
    const rendered = formatTocJson([
      {
        source: "stdin",
        changed: true,
        headings: [{ level: 1, text: "Title", slug: "title", line: 1 }],
        markdown: "# Title\n",
      },
    ]);
    assert.equal(rendered, `${JSON.stringify(JSON.parse(rendered), null, 2)}\n`);
    assert.deepEqual(JSON.parse(rendered), [
      {
        source: "stdin",
        changed: true,
        headings: [{ level: 1, text: "Title", slug: "title", line: 1 }],
        markdown: "# Title\n",
      },
    ]);
  });
});

describe("lint", () => {
  test("reports empty headings and skipped levels with line numbers", () => {
    assert.deepEqual(
      lintMarkdown(
        doc(["# Title", "", "#", "", "### Jump", "", "##### Wide", "", "## Back", "", "###"]),
      ),
      [
        { line: 3, rule: "empty-heading", message: "empty heading" },
        {
          line: 5,
          rule: "skipped-heading-level",
          message: "skipped heading level: h1 to h3 skips h2",
        },
        {
          line: 7,
          rule: "skipped-heading-level",
          message: "skipped heading level: h3 to h5 skips h4",
        },
        { line: 11, rule: "empty-heading", message: "empty heading" },
      ],
    );
    assert.deepEqual(
      lintMarkdown(doc(["# Start", "", "#### Far"])),
      [
        {
          line: 3,
          rule: "skipped-heading-level",
          message: "skipped heading level: h1 to h4 skips h2, h3",
        },
      ],
    );
    assert.deepEqual(lintMarkdown(doc(["### First", "", "## Second", "", "### Third"])), []);
    assert.deepEqual(lintMarkdown(doc(["Title", "=====", "", "### Deep"])), [
      {
        line: 4,
        rule: "skipped-heading-level",
        message: "skipped heading level: h1 to h3 skips h2",
      },
    ]);
    assert.deepEqual(
      lintMarkdown(doc(["# Shown", "", "```", "### Hidden", "```", "", "#"])),
      [{ line: 7, rule: "empty-heading", message: "empty heading" }],
    );
  });
});

describe("heading text and slugs", () => {
  test("strips inline markup and keeps literal escapes and code", () => {
    assert.equal(headingPlainText("**Bold** and *emphasis*"), "Bold and emphasis");
    assert.equal(headingPlainText("**a *b* c**"), "a b c");
    assert.equal(headingPlainText("***both***"), "both");
    assert.equal(headingPlainText("__dunder__"), "dunder");
    assert.equal(headingPlainText("_em_"), "em");
    assert.equal(headingPlainText("snake_case"), "snake_case");
    assert.equal(headingPlainText("it_em_now"), "it_em_now");
    assert.equal(headingPlainText("~~gone~~"), "gone");
    assert.equal(headingPlainText("Rock &amp; Roll"), "Rock & Roll");
    assert.equal(headingPlainText("Using `npm test`"), "Using npm test");
    assert.equal(headingPlainText("Use `**literal**`"), "Use **literal**");
    assert.equal(headingPlainText("[docs](https://example.com/docs)"), "docs");
    assert.equal(headingPlainText("![alt text](img.png)"), "alt text");
    assert.equal(headingPlainText("See [notes]"), "See [notes]");
    assert.equal(headingPlainText("\\*not\\*"), "*not*");
    assert.equal(headingPlainText("AT\\&T"), "AT&T");
    assert.equal(headingPlainText("\\[docs](https://example.com)"), "[docs](https://example.com)");
    assert.equal(headingPlainText("Cafe\u0301"), "Café");
    assert.equal(headingPlainText("<code>npm</code>"), "npm");
    assert.equal(headingPlainText("<https://example.com>"), "https://example.com");
    assert.equal(headingPlainText("a &amp; b `c &amp; d`"), "a & b c &amp; d");
    assert.equal(headingPlainText("  spaced   out  "), "spaced out");
  });

  test("builds GitHub-style slugs", () => {
    assert.equal(slugify("Hello, World!"), "hello-world");
    assert.equal(slugify("Q&A"), "qa");
    assert.equal(slugify("foo_bar"), "foo_bar");
    assert.equal(slugify("Café"), "café");
    assert.equal(slugify("Hello 👋 World"), "hello--world");
    assert.equal(slugify("Don't stop"), "dont-stop");
  });

  test("parses ATX headings the way CommonMark closes them", () => {
    const heading = (markdown: string): Heading | undefined => updateMarkdown(`${markdown}\n`).headings[0];
    assert.equal(heading("# #")?.text, "");
    assert.equal(heading("# #")?.level, 1);
    assert.equal(heading("## ###")?.text, "");
    assert.equal(heading("## ###")?.level, 2);
    assert.equal(heading("## foo#")?.text, "foo#");
    assert.equal(heading("## foo ##")?.text, "foo");
    assert.equal(heading("## foo ## bar ##")?.text, "foo ## bar");
    assert.equal(heading("   # Indented")?.text, "Indented");
    assert.deepEqual(updateMarkdown("#title\n").headings, []);
    assert.deepEqual(updateMarkdown("####### too many\n").headings, []);
  });
});

describe("updateMarkdown", () => {
  test("inserts a table of contents after the first heading", () => {
    const result = expectUpdate(
      doc(["# Title", "", "## Section"]),
      doc([
        "# Title",
        "",
        DEFAULT_START,
        "- [Title](#title)",
        "  - [Section](#section)",
        DEFAULT_END,
        "",
        "## Section",
      ]),
    );
    assert.deepEqual(
      result.headings.map((heading) => [heading.level, heading.text, heading.slug, heading.line]),
      [
        [1, "Title", "title", 1],
        [2, "Section", "section", 3],
      ],
    );
  });

  test("replaces an existing region and leaves the surrounding text", () => {
    expectUpdate(
      doc([
        "# Title",
        "",
        DEFAULT_START,
        "- [Old](#old)",
        DEFAULT_END,
        "",
        "## Section",
      ]),
      doc([
        "# Title",
        "",
        DEFAULT_START,
        "- [Title](#title)",
        "  - [Section](#section)",
        DEFAULT_END,
        "",
        "## Section",
      ]),
    );
  });

  test("is unchanged when the table of contents is already current", () => {
    const current = doc([
      "# Title",
      "",
      DEFAULT_START,
      "- [Title](#title)",
      "  - [Section](#section)",
      DEFAULT_END,
      "",
      "## Section",
    ]);
    expectUpdate(current, current);
  });

  test("omits the level-1 title without forgetting its slug", () => {
    expectUpdate(
      doc(["# Guide", "", "## Guide"]),
      doc(["# Guide", "", DEFAULT_START, "- [Guide](#guide-1)", DEFAULT_END, "", "## Guide"]),
      { skipTitle: true },
    );
    expectUpdate(
      doc(["# Guide", "", "## Guide"]),
      doc([
        "# Guide",
        "",
        DEFAULT_START,
        "- [Guide](#guide)",
        "  - [Guide](#guide-1)",
        DEFAULT_END,
        "",
        "## Guide",
      ]),
    );
    const filtered = updateMarkdown(doc(["# Guide", "", "## Guide"]), { minLevel: 2 });
    assert.deepEqual(labels(filtered), [[2, "Guide", "guide-1"]]);
  });

  test("filters levels and indents from the shallowest included heading", () => {
    const input = doc(["# One", "", "## Two", "", "### Three"]);
    expectUpdate(
      input,
      doc([
        "# One",
        "",
        DEFAULT_START,
        "- [Two](#two)",
        "  - [Three](#three)",
        DEFAULT_END,
        "",
        "## Two",
        "",
        "### Three",
      ]),
      { minLevel: 2, maxLevel: 3 },
    );
    expectUpdate(
      input,
      doc([
        "# One",
        "",
        DEFAULT_START,
        "- [One](#one)",
        "  - [Two](#two)",
        DEFAULT_END,
        "",
        "## Two",
        "",
        "### Three",
      ]),
      { maxLevel: 2 },
    );
  });

  test("numbers ordered lists and restarts deeper counters", () => {
    expectUpdate(
      doc(["# A", "", "## B", "", "## C", "", "# D"]),
      doc([
        "# A",
        "",
        DEFAULT_START,
        "1. [A](#a)",
        "   1. [B](#b)",
        "   2. [C](#c)",
        "2. [D](#d)",
        DEFAULT_END,
        "",
        "## B",
        "",
        "## C",
        "",
        "# D",
      ]),
      { bullet: "1." },
    );
    expectUpdate(
      doc(["# A", "", "### C"]),
      doc(["# A", "", DEFAULT_START, "* [A](#a)", "    * [C](#c)", DEFAULT_END, "", "### C"]),
      { bullet: "*" },
    );
  });

  test("nests duplicate anchors and can stop at --max-depth", () => {
    const input = doc(["# Notes", "", "## Notes", "", "### Notes", "", "#### Extra"]);
    expectUpdate(
      input,
      doc([
        "# Notes",
        "",
        DEFAULT_START,
        "- [Notes](#notes)",
        "  - [Notes](#notes-1)",
        "    - [Notes](#notes-2)",
        "      - [Extra](#extra)",
        DEFAULT_END,
        "",
        "## Notes",
        "",
        "### Notes",
        "",
        "#### Extra",
      ]),
    );
    expectUpdate(
      input,
      doc([
        "# Notes",
        "",
        DEFAULT_START,
        "- [Notes](#notes)",
        "  - [Notes](#notes-1)",
        DEFAULT_END,
        "",
        "## Notes",
        "",
        "### Notes",
        "",
        "#### Extra",
      ]),
      { maxDepth: 2 },
    );
    assert.deepEqual(labels(updateMarkdown(input, { maxDepth: 1 })), [[1, "Notes", "notes"]]);
    assert.deepEqual(labels(updateMarkdown(input, { minLevel: 2, maxDepth: 1 })), [[2, "Notes", "notes-1"]]);
    assert.deepEqual(labels(updateMarkdown(input, { skipTitle: true, maxDepth: 2 })), [
      [2, "Notes", "notes-1"],
      [3, "Notes", "notes-2"],
    ]);
    assert.throws(() => updateMarkdown(input, { maxDepth: 0 }), /maximum list depth/);
  });

  test("numbers the list and can start below the top depth", () => {
    const input = doc(["# One", "", "## Two", "", "### Three", "", "## Four"]);
    expectUpdate(
      input,
      doc([
        "# One",
        "",
        DEFAULT_START,
        "1. [Two](#two)",
        "   1. [Three](#three)",
        "2. [Four](#four)",
        DEFAULT_END,
        "",
        "## Two",
        "",
        "### Three",
        "",
        "## Four",
      ]),
      { bullet: "1.", minDepth: 2 },
    );
    assert.deepEqual(labels(updateMarkdown(input, { minDepth: 2, maxDepth: 2 })), [
      [2, "Two", "two"],
      [2, "Four", "four"],
    ]);
    assert.deepEqual(labels(updateMarkdown(input, { minDepth: 3 })), [[3, "Three", "three"]]);
    assert.throws(() => updateMarkdown(input, { minDepth: 3, maxDepth: 2 }), /cannot be greater/);
    assert.throws(() => updateMarkdown(input, { minDepth: 0 }), /minimum list depth/);
  });

  test("indents an ordered child under a two-digit item", () => {
    const rows = Array.from({ length: 10 }, (_unused, index) => `# Item ${index + 1}`);
    const result = updateMarkdown(doc([...rows, "## Child"]), { bullet: "1." });
    const toc = result.markdown.split("\n");
    assert.equal(
      toc.find((line) => line.includes("[Item 10]")),
      "10. [Item 10](#item-10)",
    );
    assert.equal(
      toc.find((line) => line.includes("[Child]")),
      "    1. [Child](#child)",
    );
    assert.equal(result.headings[0]?.slug, "item-1");
    assert.equal(result.headings.at(-1)?.slug, "child");
    const again = updateMarkdown(result.markdown, { bullet: "1." });
    assert.equal(again.markdown, result.markdown);
    assert.equal(again.changed, false);
  });

  test("numbers duplicate slugs, including a later heading that matches a suffix", () => {
    expectUpdate(
      doc(["# foo", "# foo-1", "# foo"]),
      doc([
        "# foo",
        "",
        DEFAULT_START,
        "- [foo](#foo)",
        "- [foo-1](#foo-1)",
        "- [foo](#foo-2)",
        DEFAULT_END,
        "",
        "# foo-1",
        "# foo",
      ]),
    );
    expectUpdate(
      doc(["# #", "# #"]),
      doc([
        "# #",
        "",
        DEFAULT_START,
        "- [(empty)](#)",
        "- [(empty)](#-1)",
        DEFAULT_END,
        "",
        "# #",
      ]),
    );
  });

  test("escapes brackets in link text", () => {
    expectUpdate(
      doc(["# See [notes]"]),
      doc(["# See [notes]", "", DEFAULT_START, "- [See \\[notes\\]](#see-notes)", DEFAULT_END]),
    );
  });

  test("recognizes single-line setext headings and not thematic breaks", () => {
    expectUpdate(
      doc(["Title", "===", "", "Section", "---"]),
      doc([
        "Title",
        "===",
        "",
        DEFAULT_START,
        "- [Title](#title)",
        "  - [Section](#section)",
        DEFAULT_END,
        "",
        "Section",
        "---",
      ]),
    );
    const result = expectUpdate(
      doc(["Title", "-"]),
      doc(["Title", "-", "", DEFAULT_START, "- [Title](#title)", DEFAULT_END]),
    );
    assert.equal(result.headings[0]?.level, 2);
    expectUpdate(
      doc(["Title", " ==="]),
      doc(["Title", " ===", "", DEFAULT_START, "- [Title](#title)", DEFAULT_END]),
    );
    expectUpdate(doc(["Title", "___"]), doc([DEFAULT_START, DEFAULT_END, "", "Title", "___"]));
    expectUpdate(doc(["Title", "    ==="]), doc([DEFAULT_START, DEFAULT_END, "", "Title", "    ==="]));
    const emphasized = expectUpdate(
      doc(["Title *with* emphasis", "==="]),
      doc([
        "Title *with* emphasis",
        "===",
        "",
        DEFAULT_START,
        "- [Title with emphasis](#title-with-emphasis)",
        DEFAULT_END,
      ]),
    );
    assert.equal(emphasized.headings[0]?.line, 1);
    assert.equal(emphasized.headings[0]?.level, 1);
  });

  test("joins a multi-line setext paragraph and stops at a blank line", () => {
    const result = expectUpdate(
      doc([
        "First line",
        "second line",
        "===",
        "",
        "Intro stays a paragraph.",
        "",
        "Detail",
        "more detail",
        "---",
      ]),
      doc([
        "First line",
        "second line",
        "===",
        "",
        DEFAULT_START,
        "- [First line second line](#first-line-second-line)",
        "  - [Detail more detail](#detail-more-detail)",
        DEFAULT_END,
        "",
        "Intro stays a paragraph.",
        "",
        "Detail",
        "more detail",
        "---",
      ]),
    );
    assert.deepEqual(
      result.headings.map((heading) => [heading.level, heading.text, heading.slug, heading.line]),
      [
        [1, "First line second line", "first-line-second-line", 1],
        [2, "Detail more detail", "detail-more-detail", 7],
      ],
    );
    expectUpdate(
      doc(["Keep", "", "Only this", "==="]),
      doc(["Keep", "", "Only this", "===", "", DEFAULT_START, "- [Only this](#only-this)", DEFAULT_END]),
    );
    const emphasized = expectUpdate(
      doc(["*Hello", "world*", "==="]),
      doc(["*Hello", "world*", "===", "", DEFAULT_START, "- [Hello world](#hello-world)", DEFAULT_END]),
    );
    assert.equal(emphasized.headings[0]?.text, "Hello world");
    assert.deepEqual(labels(updateMarkdown(doc(["Intro", "## Real"]))), [[2, "Real", "real"]]);
  });

  test("omits headings that match an exclude pattern and keeps their anchors reserved", () => {
    const input = doc([
      "# Keep",
      "",
      "## **Draft** notes",
      "",
      "## Public",
      "",
      "### Draft inner",
      "",
      "## Keep",
    ]);
    expectUpdate(
      input,
      doc([
        "# Keep",
        "",
        DEFAULT_START,
        "- [Keep](#keep)",
        "  - [Public](#public)",
        "  - [Keep](#keep-1)",
        DEFAULT_END,
        "",
        "## **Draft** notes",
        "",
        "## Public",
        "",
        "### Draft inner",
        "",
        "## Keep",
      ]),
      { exclude: ["Draft"] },
    );
    assert.deepEqual(
      labels(updateMarkdown(doc(["# Draft", "## Draft notes"]), { exclude: ["^Draft$"] })),
      [[2, "Draft notes", "draft-notes"]],
    );
    assert.deepEqual(
      labels(updateMarkdown(doc(["# Alpha"]), { exclude: ["alpha"] })),
      [[1, "Alpha", "alpha"]],
    );
    assert.deepEqual(labels(updateMarkdown(doc(["# Alpha"]), { exclude: ["Alpha"] })), []);
    assert.deepEqual(
      labels(
        updateMarkdown(doc(["# A", "## Skip", "### Child"]), { exclude: ["^Skip$", "missing"], maxDepth: 2 }),
      ),
      [[1, "A", "a"]],
    );
    expectUpdate(
      doc(["# A", "", "## Skip", "", "### Child"]),
      doc([
        "# A",
        "",
        DEFAULT_START,
        "- [A](#a)",
        "    - [Child](#child)",
        DEFAULT_END,
        "",
        "## Skip",
        "",
        "### Child",
      ]),
      { exclude: ["^Skip$"], maxDepth: 3 },
    );
    assert.throws(() => updateMarkdown("# T\n", { exclude: ["["] }), /not a valid regular expression/);
    assert.throws(() => updateMarkdown("# T\n", { exclude: [""] }), /must not be empty/);
  });

  test("does not treat YAML front matter as headings", () => {
    expectUpdate(
      doc(["---", "title: x", "---"]),
      doc(["---", "title: x", "---", "", DEFAULT_START, DEFAULT_END]),
    );
    expectUpdate(
      doc(["---", "", "# Real"]),
      doc(["---", "", "# Real", "", DEFAULT_START, "- [Real](#real)", DEFAULT_END]),
    );
    expectUpdate(
      doc(["---", "description: # not a heading", "---", "", "# Notes"]),
      doc([
        "---",
        "description: # not a heading",
        "---",
        "",
        "# Notes",
        "",
        DEFAULT_START,
        "- [Notes](#notes)",
        DEFAULT_END,
      ]),
    );
  });

  test("ignores headings in fences, comments, quotes, and lists", () => {
    expectUpdate(
      doc(["# Out", "", "````", "```", "# Hidden", "````", "", "## Shown"]),
      doc([
        "# Out",
        "",
        DEFAULT_START,
        "- [Out](#out)",
        "  - [Shown](#shown)",
        DEFAULT_END,
        "",
        "````",
        "```",
        "# Hidden",
        "````",
        "",
        "## Shown",
      ]),
    );
    expectUpdate(
      doc(["```js `nope`", "# Real"]),
      doc(["```js `nope`", "# Real", "", DEFAULT_START, "- [Real](#real)", DEFAULT_END]),
    );
    expectUpdate(
      doc(["~~~js `ok`", "# Hidden", "~~~", "", "## Shown"]),
      doc([
        "~~~js `ok`",
        "# Hidden",
        "~~~",
        "",
        "## Shown",
        "",
        DEFAULT_START,
        "- [Shown](#shown)",
        DEFAULT_END,
      ]),
    );
    expectUpdate(
      doc(["# Real", "```", "## Hidden"]),
      doc(["# Real", "", DEFAULT_START, "- [Real](#real)", DEFAULT_END, "", "```", "## Hidden"]),
    );
    expectUpdate(
      doc(["# Title", "", "> ## Quoted", "", "- # Not a heading", "", "---", "", "## Real"]),
      doc([
        "# Title",
        "",
        DEFAULT_START,
        "- [Title](#title)",
        "  - [Real](#real)",
        DEFAULT_END,
        "",
        "> ## Quoted",
        "",
        "- # Not a heading",
        "",
        "---",
        "",
        "## Real",
      ]),
    );
    expectUpdate(
      doc(["<!--", "## Hidden", "-->", "", "## After"]),
      doc(["<!--", "## Hidden", "-->", "", "## After", "", DEFAULT_START, "- [After](#after)", DEFAULT_END]),
    );
    expectUpdate(
      doc(["# Visible <!-- unclosed", "## Hidden", "-->", "## After"]),
      doc([
        "# Visible <!-- unclosed",
        "",
        DEFAULT_START,
        "- [Visible](#visible)",
        "  - [Hidden](#hidden)",
        "  - [After](#after)",
        DEFAULT_END,
        "",
        "## Hidden",
        "-->",
        "## After",
      ]),
    );
  });

  test("does not treat markers in fences or comments as a table of contents", () => {
    expectUpdate(
      doc(["# Title", "", "```", DEFAULT_START, DEFAULT_END, "```", "", "## Section"]),
      doc([
        "# Title",
        "",
        DEFAULT_START,
        "- [Title](#title)",
        "  - [Section](#section)",
        DEFAULT_END,
        "",
        "```",
        DEFAULT_START,
        DEFAULT_END,
        "```",
        "",
        "## Section",
      ]),
    );
    expectUpdate(
      doc(["# Title", "", "<!--", DEFAULT_START, "-->", "", "## Section"]),
      doc([
        "# Title",
        "",
        DEFAULT_START,
        "- [Title](#title)",
        "  - [Section](#section)",
        DEFAULT_END,
        "",
        "<!--",
        DEFAULT_START,
        "-->",
        "",
        "## Section",
      ]),
    );
  });

  test("drops headings inside the generated region and keeps the marker indent", () => {
    expectUpdate(
      doc(["# Title", "", DEFAULT_START, "## Title", DEFAULT_END]),
      doc(["# Title", "", DEFAULT_START, "- [Title](#title)", DEFAULT_END]),
    );
    expectUpdate(
      doc([
        "# Title",
        "",
        `  ${DEFAULT_START}`,
        "  - [Old](#old)",
        `  ${DEFAULT_END}`,
        "",
        "## Next",
      ]),
      doc([
        "# Title",
        "",
        `  ${DEFAULT_START}`,
        "  - [Title](#title)",
        "    - [Next](#next)",
        `  ${DEFAULT_END}`,
        "",
        "## Next",
      ]),
    );
  });

  test("accepts custom markers and preserves newlines", () => {
    expectUpdate(
      doc(["# Title"]),
      doc(["# Title", "", "<!-- toc -->", "- [Title](#title)", "<!-- /toc -->"]),
      { startMarker: "<!-- toc -->", endMarker: "<!-- /toc -->" },
    );
    expectUpdate(
      "# Title\r\n\r\n## Section\r\n",
      ["# Title", "", DEFAULT_START, "- [Title](#title)", "  - [Section](#section)", DEFAULT_END, "", "## Section"].join(
        "\r\n",
      ) + "\r\n",
    );
    expectUpdate(
      "# Title",
      ["# Title", "", DEFAULT_START, "- [Title](#title)", DEFAULT_END].join("\n"),
      {},
    );
    expectUpdate("\uFEFF# Title\n", `\uFEFF${doc(["# Title", "", DEFAULT_START, "- [Title](#title)", DEFAULT_END])}`);
    expectUpdate("", doc([DEFAULT_START, DEFAULT_END]));
  });

  test("reports marker and level errors", () => {
    assert.throws(
      () => updateMarkdown(doc([DEFAULT_START, DEFAULT_END, DEFAULT_START, DEFAULT_END])),
      (error: unknown) => error instanceof TocError && /multiple table of contents regions/.test(error.message),
    );
    assert.throws(
      () => updateMarkdown(doc([DEFAULT_START])),
      (error: unknown) => error instanceof TocError && /unclosed table of contents/.test(error.message),
    );
    assert.throws(
      () => updateMarkdown(doc([DEFAULT_END])),
      (error: unknown) => error instanceof TocError && /without an opening marker/.test(error.message),
    );
    assert.throws(
      () => updateMarkdown("# T\n", { minLevel: 4, maxLevel: 2 }),
      /cannot be greater/,
    );
    assert.throws(
      () => updateMarkdown("# T\n", { startMarker: "X", endMarker: "X" }),
      /must be different/,
    );
  });
});

describe("fixtures", () => {
  test("each fixture selects the expected headings", () => {
    const cases: Record<string, Array<[number, string, string]>> = {
      "guide.md": [
        [1, "Guide", "guide"],
        [2, "Install", "install"],
        [2, "Usage", "usage"],
        [3, "Flags", "flags"],
        [2, "See also", "see-also"],
      ],
      "setext.md": [
        [1, "Setext title", "setext-title"],
        [2, "Section two", "section-two"],
      ],
      "setext-multi.md": [
        [1, "First line second line", "first-line-second-line"],
        [2, "Detail more detail", "detail-more-detail"],
      ],
      "front-matter.md": [
        [1, "Notes", "notes"],
        [2, "First", "first"],
      ],
      "duplicates.md": [
        [1, "Duplicate", "duplicate"],
        [2, "Alpha", "alpha"],
        [2, "Beta", "beta"],
        [2, "Alpha", "alpha-1"],
        [2, "Alpha-1", "alpha-1-1"],
      ],
      "inline.md": [
        [1, "Inline", "inline"],
        [2, "Using npm test", "using-npm-test"],
        [2, "Read the docs", "read-the-docs"],
        [2, "Bold and emphasis", "bold-and-emphasis"],
        [2, "Rock & Roll", "rock--roll"],
        [2, "Café au lait", "café-au-lait"],
        [2, "Don't stop", "dont-stop"],
        [2, "Trim me", "trim-me"],
        [2, "Hello 👋 World", "hello--world"],
        [2, "C++ tips", "c-tips"],
      ],
      "fenced.md": [
        [1, "Fenced", "fenced"],
        [2, "Real", "real"],
        [2, "After comment", "after-comment"],
      ],
      "no-headings.md": [],
      "nested.md": [
        [1, "One", "one"],
        [2, "Two", "two"],
        [3, "Three", "three"],
        [4, "Four", "four"],
        [5, "Five", "five"],
        [6, "Six", "six"],
        [2, "Two again", "two-again"],
      ],
    };
    for (const [name, expected] of Object.entries(cases)) {
      const result = updateMarkdown(readFileSync(join(fixtures, name), "utf8"));
      assert.deepEqual(labels(result), expected, name);
      const again = updateMarkdown(result.markdown);
      assert.equal(again.markdown, result.markdown, name);
      assert.equal(again.changed, false, name);
    }
  });

  test("an unclosed marker is an error", () => {
    assert.throws(
      () => updateMarkdown(readFileSync(join(fixtures, "unclosed.md"), "utf8")),
      /unclosed table of contents/,
    );
  });

  test("guide headings keep their original line numbers", () => {
    const result = updateMarkdown(readFileSync(join(fixtures, "guide.md"), "utf8"));
    assert.deepEqual(
      result.headings.map((heading) => heading.line),
      [1, 5, 9, 11, 19],
    );
  });
});

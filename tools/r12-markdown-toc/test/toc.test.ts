import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_END,
  DEFAULT_START,
  checkIndex,
  checkMarkdown,
  fixHeadingLinks,
  fixSkippedHeadings,
  formatCheckReport,
  formatLintJson,
  headingPlainText,
  lintDocuments,
  renderFolderIndex,
  slugify,
  stripMarkdown,
  unifiedDiff,
  updateMarkdown,
  type TocOptions,
} from "../src/toc.ts";

const fixtures = fileURLToPath(new URL("../fixtures/", import.meta.url));

function doc(rows: readonly string[]): string {
  return `${rows.join("\n")}\n`;
}

function expectUpdate(input: string, output: string, partial: Partial<TocOptions> = {}): void {
  const result = updateMarkdown(input, partial);
  assert.equal(result.markdown, output);
  assert.equal(result.changed, input !== output);
  const again = updateMarkdown(result.markdown, partial);
  assert.equal(again.markdown, output);
  assert.equal(again.changed, false);
}

describe("headings", () => {
  test("strips inline markup and builds slugs", () => {
    assert.equal(headingPlainText("**Bold** and *emphasis*"), "Bold and emphasis");
    assert.equal(headingPlainText("Using `npm test`"), "Using npm test");
    assert.equal(headingPlainText("[docs](https://example.com)"), "docs");
    assert.equal(headingPlainText("Rock &amp; Roll"), "Rock & Roll");
    assert.equal(slugify("Hello, World!"), "hello-world");
    assert.equal(slugify("Café"), "café");
  });

  test("inserts a nested table of contents after the title", () => {
    expectUpdate(
      doc(["# Title", "", "## Section", "", "### Detail"]),
      doc([
        "# Title",
        "",
        DEFAULT_START,
        "- [Title](#title)",
        "  - [Section](#section)",
        "    - [Detail](#detail)",
        DEFAULT_END,
        "",
        "## Section",
        "",
        "### Detail",
      ]),
    );
  });

  test("replaces a stale region and keeps duplicate anchors", () => {
    expectUpdate(
      doc(["# Notes", "", DEFAULT_START, "- [Old](#old)", DEFAULT_END, "", "## Notes"]),
      doc([
        "# Notes",
        "",
        DEFAULT_START,
        "- [Notes](#notes)",
        "  - [Notes](#notes-1)",
        DEFAULT_END,
        "",
        "## Notes",
      ]),
    );
  });

  test("joins setext lines and ignores fenced headings", () => {
    expectUpdate(
      doc(["First line", "second line", "===", "", "```", "## Hidden", "```", "", "## Shown"]),
      doc([
        "First line",
        "second line",
        "===",
        "",
        DEFAULT_START,
        "- [First line second line](#first-line-second-line)",
        "  - [Shown](#shown)",
        DEFAULT_END,
        "",
        "```",
        "## Hidden",
        "```",
        "",
        "## Shown",
      ]),
    );
  });

  test("does not treat front matter as a heading", () => {
    const result = updateMarkdown(doc(["---", "title: # nope", "---", "", "# Notes", "", "## First"]));
    assert.deepEqual(
      result.headings.map((heading) => [heading.level, heading.text, heading.slug]),
      [
        [1, "Notes", "notes"],
        [2, "First", "first"],
      ],
    );
  });

  test("nests duplicate anchors and stops at --max-depth", () => {
    const input = doc(["# Notes", "", "## Notes", "", "### Notes", "", "# foo", "# foo-1", "# foo"]);
    const full = updateMarkdown(input);
    assert.equal(
      full.markdown,
      doc([
        "# Notes",
        "",
        DEFAULT_START,
        "- [Notes](#notes)",
        "  - [Notes](#notes-1)",
        "    - [Notes](#notes-2)",
        "- [foo](#foo)",
        "- [foo-1](#foo-1)",
        "- [foo](#foo-2)",
        DEFAULT_END,
        "",
        "## Notes",
        "",
        "### Notes",
        "",
        "# foo",
        "# foo-1",
        "# foo",
      ]),
    );
    const limited = updateMarkdown(input, { maxDepth: 2 });
    assert.deepEqual(
      limited.headings.map((heading) => heading.slug),
      ["notes", "notes-1", "foo", "foo-1", "foo-2"],
    );
    assert.match(limited.markdown, /  - \[Notes\]\(#notes-1\)/);
    assert.doesNotMatch(limited.markdown, /#notes-2/);
    assert.deepEqual(
      updateMarkdown(input, { maxDepth: 1 }).headings.map((heading) => heading.slug),
      ["notes", "foo", "foo-1", "foo-2"],
    );
    assert.throws(() => updateMarkdown(input, { maxDepth: 0 }), /maximum list depth/);
  });

  test("drops the top of the list with --min-depth and indents what remains", () => {
    const input = doc(["# One", "", "## Two", "", "### Three", "", "## Four"]);
    const dropped = updateMarkdown(input, { minDepth: 2, tocStyle: "numbers" });
    assert.equal(
      dropped.markdown,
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
    );
    assert.deepEqual(
      updateMarkdown(input, { minDepth: 2, maxDepth: 2 }).headings.map((heading) => heading.slug),
      ["two", "four"],
    );
    assert.deepEqual(
      updateMarkdown(doc(["# Notes", "", "## Notes", "", "### Notes"]), { minDepth: 2 }).headings.map((heading) => heading.slug),
      ["notes-1", "notes-2"],
    );
    assert.equal(
      renderFolderIndex([{ href: "a.md", fallbackLabel: "a", markdown: "# One\n\n## Two\n\n### Three\n" }], "Docs", {
        minDepth: 2,
      }),
      ["# Docs", "", "- [One](a.md)", "  - [Two](a.md#two)", "    - [Three](a.md#three)", ""].join("\n"),
    );
    assert.throws(() => updateMarkdown(input, { minDepth: 3, maxDepth: 2 }), /cannot be greater/);
    assert.throws(() => updateMarkdown(input, { minDepth: 0 }), /minimum list depth/);
  });

  test("numbers nested lists and omits headings that match an exclude pattern", () => {
    const input = doc(["# Keep", "", "## Two", "", "### Three", "", "## **Draft** notes", "", "## Keep"]);
    const numbered = updateMarkdown(input, { tocStyle: "numbers", exclude: ["Draft"] });
    assert.equal(
      numbered.markdown,
      doc([
        "# Keep",
        "",
        DEFAULT_START,
        "1. [Keep](#keep)",
        "   1. [Two](#two)",
        "      1. [Three](#three)",
        "   2. [Keep](#keep-1)",
        DEFAULT_END,
        "",
        "## Two",
        "",
        "### Three",
        "",
        "## **Draft** notes",
        "",
        "## Keep",
      ]),
    );
    assert.deepEqual(
      updateMarkdown(doc(["# Draft", "## Draft notes"]), { exclude: ["^Draft$"] }).headings.map((heading) => heading.slug),
      ["draft-notes"],
    );
    assert.deepEqual(
      updateMarkdown(doc(["# Alpha"]), { exclude: ["alpha"] }).headings.map((heading) => heading.text),
      ["Alpha"],
    );
    assert.throws(() => updateMarkdown("# T\n", { exclude: ["["] }), /exclude pattern is not a valid regular expression/);
    assert.throws(() => updateMarkdown("# T\n", { exclude: [""] }), /exclude pattern must not be empty/);
    const picked = updateMarkdown(doc(["# API", "", "## Internal API", "", "## API", "", "### Flags"]), {
      include: ["^API$", "Flags"],
      exclude: ["Internal"],
    });
    assert.deepEqual(
      picked.headings.map((heading) => heading.slug),
      ["api", "api-1", "flags"],
    );
    assert.match(picked.markdown, /- \[API\]\(#api\)\n {2}- \[API\]\(#api-1\)\n {4}- \[Flags\]\(#flags\)/);
    assert.doesNotMatch(picked.markdown, /\[Internal/);
    assert.deepEqual(
      updateMarkdown(doc(["# Title", "", "## Detail"]), { include: ["^Detail$"] }).headings.map((heading) => [heading.text, heading.slug]),
      [["Detail", "detail"]],
    );
    assert.doesNotMatch(updateMarkdown(doc(["# Title", "", "## Detail"]), { include: ["^Detail$"] }).markdown, /\[Title\]/);
    assert.deepEqual(
      updateMarkdown(doc(["# API"]), { include: ["api"] }).headings.map((heading) => heading.text),
      [],
    );
    assert.deepEqual(
      updateMarkdown(doc(["# API"]), { include: ["API"] }).headings.map((heading) => heading.text),
      ["API"],
    );
    assert.deepEqual(
      updateMarkdown(doc(["# API", "", "## Internal API", "", "## Public"]), {
        ignoreCase: true,
        include: ["api", "public"],
        exclude: ["internal"],
      }).headings.map((heading) => heading.text),
      ["API", "Public"],
    );
    assert.deepEqual(
      updateMarkdown(doc(["# API"]), { ignoreCase: false, include: ["^api$"] }).headings.map((heading) => heading.text),
      [],
    );
    const details = doc([
      "# Guide",
      "",
      "<details>",
      "",
      "## Hidden",
      "",
      "</DETAILS>",
      "",
      "## Shown",
      "",
      "```",
      "<details>",
      "```",
      "",
      "## After code",
      "",
      "`<details>`",
      "",
      "## After code span",
    ]);
    assert.deepEqual(
      updateMarkdown(details).headings.map((heading) => heading.text),
      ["Guide", "Hidden", "Shown", "After code", "After code span"],
    );
    const skipped = updateMarkdown(details, { skipDetails: true });
    assert.deepEqual(
      skipped.headings.map((heading) => heading.text),
      ["Guide", "Shown", "After code", "After code span"],
    );
    assert.doesNotMatch(skipped.markdown, /\[Hidden\]/);
    assert.match(skipped.markdown, /\[Shown\]\(#shown\)/);
    assert.deepEqual(
      updateMarkdown(doc(["# Notes", "", "<details>", "", "## Notes", "", "</details>", "", "## Notes"]), {
        skipDetails: true,
      }).headings.map((heading) => heading.slug),
      ["notes", "notes-2"],
    );
    assert.throws(() => updateMarkdown("# T\n", { include: ["["] }), /include pattern is not a valid regular expression/);
    assert.throws(() => updateMarkdown("# T\n", { include: [""] }), /include pattern must not be empty/);
    assert.throws(() => updateMarkdown("# T\n", { tocStyle: "ordered" as "bullets" }), /bullets or numbers/);
    assert.throws(() => updateMarkdown("# T\n", { bullet: "star" as "-" }), /list marker/);
  });

  test("uses a chosen bullet and restarts numbered counters", () => {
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
    expectUpdate(
      doc(["# A", "", "## B"]),
      doc(["# A", "", DEFAULT_START, "+ [A](#a)", "  + [B](#b)", DEFAULT_END, "", "## B"]),
      { bullet: "+" },
    );
    const rows = Array.from({ length: 10 }, (_unused, index) => `# Item ${index + 1}`);
    const deep = updateMarkdown(doc([...rows, "## Child"]), { bullet: "1." });
    const toc = deep.markdown.split("\n");
    assert.equal(
      toc.find((line) => line.includes("[Item 10]")),
      "10. [Item 10](#item-10)",
    );
    assert.equal(
      toc.find((line) => line.includes("[Child]")),
      "    1. [Child](#child)",
    );
    assert.equal(updateMarkdown(deep.markdown, { bullet: "1." }).changed, false);
    const labeled = updateMarkdown(doc(["# Notes", "", "## Section"]), { contents: "## Contents" });
    assert.equal(
      labeled.markdown,
      doc([
        "# Notes",
        "",
        DEFAULT_START,
        "## Contents",
        "",
        "- [Notes](#notes)",
        "  - [Section](#section)",
        DEFAULT_END,
        "",
        "## Section",
      ]),
    );
    assert.deepEqual(
      labeled.headings.map((heading) => heading.text),
      ["Notes", "Section"],
    );
    assert.equal(
      updateMarkdown(doc(["No headings."]), { contents: "**Contents**" }).markdown,
      doc([DEFAULT_START, "**Contents**", DEFAULT_END, "", "No headings."]),
    );
    assert.throws(() => updateMarkdown("# T\n", { contents: "  " }), /contents line must be a non-empty single line/);
    assert.throws(() => updateMarkdown("# T\n", { contents: DEFAULT_END }), /must not match a table of contents marker/);
    assert.equal(
      renderFolderIndex(
        [{ href: "api.md", fallbackLabel: "api", markdown: "# API\n\n## Functions\n" }],
        "Docs",
        { bullet: "+" },
      ),
      ["# Docs", "", "+ [API](api.md)", "  + [Functions](api.md#functions)", ""].join("\n"),
    );
  });

  test("inserts after an explicit marker and prints a unified diff", () => {
    const input = doc(["# Title", "", "Intro.", "", "<!-- insert-toc -->", "", "## Section"]);
    const result = updateMarkdown(input, { insertAfter: "<!-- insert-toc -->" });
    assert.equal(
      result.markdown,
      doc([
        "# Title",
        "",
        "Intro.",
        "",
        "<!-- insert-toc -->",
        "",
        DEFAULT_START,
        "- [Title](#title)",
        "  - [Section](#section)",
        DEFAULT_END,
        "",
        "## Section",
      ]),
    );
    assert.throws(
      () => updateMarkdown(doc(["# Title", "", "## Section"]), { insertAfter: "<!-- missing -->" }),
      /insert-after marker not found: <!-- missing -->/,
    );
    assert.throws(
      () => updateMarkdown(doc(["# Title", "", "```", "<!-- insert-toc -->", "```", "", "## Section"]), { insertAfter: "<!-- insert-toc -->" }),
      /insert-after marker not found/,
    );
    const stale = doc(["# Title", "", DEFAULT_START, "- [Old](#old)", DEFAULT_END, "", "## Section"]);
    const replaced = updateMarkdown(stale, { insertAfter: "<!-- missing -->" });
    assert.match(replaced.markdown, /- \[Section\]\(#section\)/);
    assert.doesNotMatch(replaced.markdown, /\[Old\]/);
    assert.equal(
      unifiedDiff("notes.md", "# Title\n\n### Jump\n", "# Title\n\n## Jump\n"),
      ["--- notes.md", "+++ notes.md", "@@ -1,3 +1,3 @@", " # Title", " ", "-### Jump", "+## Jump", ""].join("\n"),
    );
    assert.equal(unifiedDiff("notes.md", "# Title\n", "# Title\n"), "");
  });

  test("builds a standalone index of file and heading links", () => {
    const sources = [
      { href: "api.md", fallbackLabel: "api", markdown: "# API\n\n## Functions\n" },
      { href: "guide.md", fallbackLabel: "guide", markdown: "# Guide\n\n## Install\n\n### Flags\n" },
    ];
    assert.equal(
      renderFolderIndex(sources, "Docs"),
      [
        "# Docs",
        "",
        "- [API](api.md)",
        "  - [Functions](api.md#functions)",
        "- [Guide](guide.md)",
        "  - [Install](guide.md#install)",
        "    - [Flags](guide.md#flags)",
        "",
      ].join("\n"),
    );
    assert.equal(
      renderFolderIndex(sources, "Docs", { tocStyle: "numbers", exclude: ["^Flags$"], maxDepth: 2 }),
      [
        "# Docs",
        "",
        "1. [API](api.md)",
        "   1. [Functions](api.md#functions)",
        "2. [Guide](guide.md)",
        "   1. [Install](guide.md#install)",
        "",
      ].join("\n"),
    );
    assert.equal(
      renderFolderIndex([{ href: "notes.md", fallbackLabel: "notes", markdown: "No headings.\n" }], "Index"),
      "# Index\n\n- [notes](notes.md)\n",
    );
  });

  test("indents from the shallowest heading that --max-depth keeps", () => {
    const input = doc(["# Notes", "", "## Notes", "", "### Notes", "", "#### Extra"]);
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
    assert.deepEqual(
      updateMarkdown(input, { minLevel: 2, maxDepth: 1 }).headings.map((heading) => [
        heading.level,
        heading.text,
        heading.slug,
      ]),
      [[2, "Notes", "notes-1"]],
    );
    expectUpdate(
      input,
      doc([
        "# Notes",
        "",
        DEFAULT_START,
        "- [Notes](#notes-1)",
        "  - [Notes](#notes-2)",
        DEFAULT_END,
        "",
        "## Notes",
        "",
        "### Notes",
        "",
        "#### Extra",
      ]),
      { skipTitle: true, maxDepth: 2 },
    );
  });

  test("gives an empty heading and a suffix collision their own anchors", () => {
    expectUpdate(
      doc(["# #", "# #"]),
      doc(["# #", "", DEFAULT_START, "- [(empty)](#)", "- [(empty)](#-1)", DEFAULT_END, "", "# #"]),
    );
    expectUpdate(
      doc(["# A", "", "### C"]),
      doc(["# A", "", DEFAULT_START, "- [A](#a)", "    - [C](#c)", DEFAULT_END, "", "### C"]),
    );
  });

  test("can skip the title and limit levels", () => {
    const input = doc(["# Guide", "", "## Install", "", "### Flags"]);
    const skipped = updateMarkdown(input, { skipTitle: true, maxLevel: 2 });
    assert.deepEqual(
      skipped.headings.map((heading) => heading.text),
      ["Install"],
    );
    assert.match(skipped.markdown, /- \[Install\]\(#install\)/);
    assert.doesNotMatch(skipped.markdown, /\[Guide\]/);
    assert.doesNotMatch(skipped.markdown, /\[Flags\]/);
  });
});

describe("lint", () => {
  test("reports empty headings, skipped levels, and duplicate titles", () => {
    const issues = lintDocuments([
      {
        file: "a.md",
        markdown: doc(["# Title", "", "#", "", "### Jump", "", "##### Wide", "", "## Back", "", "###"]),
      },
      {
        file: "b.md",
        markdown: doc(["Title", "=====", "", "### Deep"]),
      },
      {
        file: "c.md",
        markdown: doc(["# **Title**", "", "```", "### Hidden", "```", "", "## Only"]),
      },
      {
        file: "d.md",
        markdown: doc(["### First", "", "## Second", "", "guide", "-----"]),
      },
    ]);
    assert.deepEqual(issues, [
      {
        file: "a.md",
        line: 1,
        rule: "duplicate-title",
        message: "duplicate title: Title (also b.md:1, c.md:1)",
      },
      { file: "a.md", line: 3, rule: "empty-heading", message: "empty heading" },
      {
        file: "a.md",
        line: 5,
        rule: "skipped-heading-level",
        message: "skipped heading level: h1 to h3 skips h2",
      },
      {
        file: "a.md",
        line: 7,
        rule: "skipped-heading-level",
        message: "skipped heading level: h3 to h5 skips h4",
      },
      { file: "a.md", line: 11, rule: "empty-heading", message: "empty heading" },
      {
        file: "b.md",
        line: 1,
        rule: "duplicate-title",
        message: "duplicate title: Title (also a.md:1, c.md:1)",
      },
      {
        file: "b.md",
        line: 4,
        rule: "skipped-heading-level",
        message: "skipped heading level: h1 to h3 skips h2",
      },
      {
        file: "c.md",
        line: 1,
        rule: "duplicate-title",
        message: "duplicate title: Title (also a.md:1, b.md:1)",
      },
    ]);
    assert.deepEqual(lintDocuments([{ file: "notes.md", markdown: doc(["# Start", "", "#### Far"]) }]), [
      {
        file: "notes.md",
        line: 3,
        rule: "skipped-heading-level",
        message: "skipped heading level: h1 to h4 skips h2, h3",
      },
    ]);
    assert.deepEqual(
      lintDocuments([
        { file: "one.md", markdown: doc(["## Shared"]) },
        { file: "two.md", markdown: doc(["## Shared"]) },
        { file: "three.md", markdown: doc(["# Guide"]) },
        { file: "four.md", markdown: doc(["# guide"]) },
      ]),
      [],
    );
    assert.deepEqual(
      lintDocuments([
        {
          file: "notes.md",
          markdown: doc(["# Notes", "", "### **Notes**", "", "```", "## Notes", "```", "", "## Other", "", "## notes", "", "# API"]),
        },
      ]),
      [
        {
          file: "notes.md",
          line: 1,
          rule: "duplicate-heading",
          message: "duplicate heading: Notes (also 3)",
        },
        {
          file: "notes.md",
          line: 3,
          rule: "skipped-heading-level",
          message: "skipped heading level: h1 to h3 skips h2",
        },
        {
          file: "notes.md",
          line: 3,
          rule: "duplicate-heading",
          message: "duplicate heading: Notes (also 1)",
        },
      ],
    );
    const emptyTitles = lintDocuments([
      { file: "left.md", markdown: doc(["#"]) },
      { file: "right.md", markdown: doc(["#"]) },
    ]);
    assert.deepEqual(emptyTitles, [
      { file: "left.md", line: 1, rule: "empty-heading", message: "empty heading" },
      {
        file: "left.md",
        line: 1,
        rule: "duplicate-title",
        message: "duplicate title: (empty) (also right.md:1)",
      },
      { file: "right.md", line: 1, rule: "empty-heading", message: "empty heading" },
      {
        file: "right.md",
        line: 1,
        rule: "duplicate-title",
        message: "duplicate title: (empty) (also left.md:1)",
      },
    ]);
    assert.equal(formatLintJson(emptyTitles), `${JSON.stringify(emptyTitles, null, 2)}\n`);
  });
});

describe("fix headings", () => {
  test("raises skipped headings and leaves fences, comments, and the list alone", () => {
    const source = doc([
      "# Title",
      "",
      "### Jump",
      "",
      "##### Wide",
      "",
      "  ##### Kept ##",
      "",
      "######",
      "",
      "```",
      "### Hidden",
      "```",
      "",
      DEFAULT_START,
      "### Listed",
      DEFAULT_END,
    ]);
    const fixed = fixSkippedHeadings(source);
    assert.equal(
      fixed,
      doc([
        "# Title",
        "",
        "## Jump",
        "",
        "### Wide",
        "",
        "  #### Kept ##",
        "",
        "#####",
        "",
        "```",
        "### Hidden",
        "```",
        "",
        DEFAULT_START,
        "### Listed",
        DEFAULT_END,
      ]),
    );
    assert.deepEqual(
      lintDocuments([{ file: "notes.md", markdown: fixed }]).filter((issue) => issue.rule === "skipped-heading-level"),
      [],
    );
    assert.deepEqual(lintDocuments([{ file: "notes.md", markdown: fixed }]), [
      { file: "notes.md", line: 9, rule: "empty-heading", message: "empty heading" },
    ]);
    assert.equal(fixSkippedHeadings(fixed), fixed);
    assert.equal(fixSkippedHeadings("### First\r\n\r\n##### Next\r\n"), "### First\r\n\r\n#### Next\r\n");
    const setext = doc(["Title", "=====", "", "### Deep"]);
    assert.equal(fixSkippedHeadings(setext), doc(["Title", "=====", "", "## Deep"]));
  });
});

describe("check format", () => {
  test("explains a missing list, a stale list, and an index", () => {
    const missing = checkMarkdown("notes.md", doc(["# Title", "", "## Section"]));
    assert.deepEqual(missing, {
      file: "notes.md",
      reason: "missing",
      message: "table of contents is missing",
      details: ["missing entry: - [Title](#title)", "missing entry:   - [Section](#section)"],
    });
    const stale = [
      "# Title",
      "",
      DEFAULT_START,
      "- [Other](#other)",
      DEFAULT_END,
      "",
      "## Section",
    ];
    assert.deepEqual(checkMarkdown("notes.md", doc(stale)), {
      file: "notes.md",
      reason: "mismatch",
      message: "table of contents does not match the headings",
      details: [
        "unexpected entry: - [Other](#other)",
        "missing entry: - [Title](#title)",
        "missing entry:   - [Section](#section)",
      ],
    });
    const current = updateMarkdown(doc(["# Title", "", "## Section"])).markdown;
    assert.equal(checkMarkdown("notes.md", current), undefined);
    assert.equal(checkIndex("index.md", "# Docs\n\n- [A](a.md)\n", "# Docs\n\n- [A](a.md)\n"), undefined);
    const absent = checkIndex("index.md", undefined, "# Docs\n\n- [A](a.md)\n");
    assert.deepEqual(absent, {
      file: "index.md",
      reason: "missing",
      message: "index is missing",
      details: ["missing line: # Docs", "missing line: - [A](a.md)"],
    });
    const wrong = checkIndex("index.md", "stale\n", "# Docs\n\n- [A](a.md)\n");
    assert.deepEqual(wrong, {
      file: "index.md",
      reason: "mismatch",
      message: "index does not match",
      details: ["unexpected line: stale", "missing line: # Docs", "missing line: - [A](a.md)"],
    });
    assert.deepEqual(checkIndex("index.md", "# Docs\n\n- [A](a.md)\n\n", "# Docs\n\n- [A](a.md)\n")?.details, [
      "index whitespace differs",
    ]);
    assert.equal(formatCheckReport([], "json"), "[]\n");
    assert.equal(formatCheckReport([], "markdown"), "");
    assert.equal(
      formatCheckReport(missing === undefined ? [] : [missing], "markdown"),
      ["## notes.md", "", "table of contents is missing", "", "missing entry: - [Title](#title)", "missing entry:   - [Section](#section)", ""].join("\n"),
    );
    assert.equal(formatCheckReport(missing === undefined ? [] : [missing], "json"), `${JSON.stringify([missing], null, 2)}\n`);
  });
});

describe("strip", () => {
  test("removes a table of contents and collapses the surrounding blank line", () => {
    const input = doc([
      "# Title",
      "",
      DEFAULT_START,
      "- [Title](#title)",
      "  - [Section](#section)",
      DEFAULT_END,
      "",
      "## Section",
    ]);
    const stripped = stripMarkdown(input);
    assert.equal(stripped.changed, true);
    assert.equal(stripped.markdown, doc(["# Title", "", "## Section"]));
    assert.equal(stripMarkdown(stripped.markdown).changed, false);
    assert.equal(
      stripMarkdown(doc([DEFAULT_START, "- [Title](#title)", DEFAULT_END, "", "# Title"])).markdown,
      doc(["# Title"]),
    );
    assert.throws(() => stripMarkdown(doc([DEFAULT_START, "- [Title](#title)"])), /unclosed table of contents/);
  });
});

describe("fix links", () => {
  test("rewrites a broken fragment to the closest heading anchor", () => {
    const source = doc([
      "# Install",
      "",
      "## Flags",
      "",
      "See [docs](#instal), [ok](#install), and [web](https://example.com#instal).",
      "",
      "Also [cased](#Install) and [near](#flag).",
      "",
      "```",
      "See [skip](#instal).",
      "```",
      "",
      "    [code](#instal)",
      "",
      "<!-- [hidden](#instal) -->",
      "",
      "![pic](#instal)",
      "",
      "[ref]: #instal",
      "",
      DEFAULT_START,
      "- [Nope](#nope)",
      DEFAULT_END,
    ]);
    const fixed = fixHeadingLinks(source);
    assert.deepEqual(fixed.fixes, [
      { line: 5, from: "instal", to: "install" },
      { line: 7, from: "Install", to: "install" },
      { line: 7, from: "flag", to: "flags" },
      { line: 19, from: "instal", to: "install" },
    ]);
    assert.match(fixed.markdown, /\[docs\]\(#install\)/);
    assert.match(fixed.markdown, /\[ok\]\(#install\)/);
    assert.match(fixed.markdown, /example\.com#instal/);
    assert.match(fixed.markdown, /See \[skip\]\(#instal\)/);
    assert.match(fixed.markdown, /\[code\]\(#instal\)/);
    assert.match(fixed.markdown, /\[hidden\]\(#instal\)/);
    assert.match(fixed.markdown, /!\[pic\]\(#instal\)/);
    assert.match(fixed.markdown, /\[ref\]: #install/);
    assert.match(fixed.markdown, /- \[Nope\]\(#nope\)/);
    assert.equal(fixHeadingLinks(fixed.markdown).fixes.length, 0);
    assert.equal(fixHeadingLinks(fixed.markdown).markdown, fixed.markdown);
    const tied = fixHeadingLinks(doc(["# Cat", "", "# Car", "", "See [x](#cap)."]));
    assert.deepEqual(tied.fixes, [{ line: 5, from: "cap", to: "cat" }]);
    const duplicate = fixHeadingLinks(doc(["# Alpha", "", "# Alpha", "", "See [x](#alpha-2)."]));
    assert.deepEqual(duplicate.fixes, [{ line: 5, from: "alpha-2", to: "alpha-1" }]);
    assert.deepEqual(fixHeadingLinks(doc(["See [x](#missing)."])).fixes, []);
    assert.equal(fixHeadingLinks("# Title\r\n\r\nSee [a](#titl).\r\n").markdown, "# Title\r\n\r\nSee [a](#title).\r\n");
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
        [1, "Setext title continues here", "setext-title-continues-here"],
        [2, "Section two", "section-two"],
      ],
      "duplicates.md": [
        [1, "Duplicate", "duplicate"],
        [2, "Alpha", "alpha"],
        [2, "Beta", "beta"],
        [2, "Alpha", "alpha-1"],
        [2, "Alpha-1", "alpha-1-1"],
      ],
      "fenced.md": [
        [1, "Fenced", "fenced"],
        [2, "Real", "real"],
        [2, "After comment", "after-comment"],
      ],
      "nested.md": [
        [1, "One", "one"],
        [2, "Two", "two"],
        [3, "Three", "three"],
        [4, "Four", "four"],
        [2, "Two again", "two-again"],
      ],
      "no-headings.md": [],
      "front-matter.md": [
        [1, "Notes", "notes"],
        [2, "First", "first"],
      ],
    };
    for (const [name, expected] of Object.entries(cases)) {
      const result = updateMarkdown(readFileSync(join(fixtures, name), "utf8"));
      assert.deepEqual(
        result.headings.map((heading) => [heading.level, heading.text, heading.slug]),
        expected,
        name,
      );
      assert.equal(updateMarkdown(result.markdown).changed, false, name);
    }
  });
});

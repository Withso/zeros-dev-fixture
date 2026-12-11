import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { VERSION, main, parseArgs } from "../src/cli.ts";
import { updateMarkdown } from "../src/toc.ts";

const cliPath = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const fixturesDir = join(packageRoot, "fixtures");
const expectedDir = join(fixturesDir, "expected");

function runCli(args: readonly string[], cwd?: string, input?: string): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: "utf8",
    input,
    timeout: 15_000,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: `${result.stderr ?? ""}${result.error?.message ?? ""}`,
  };
}

describe("command line", () => {
  test("shows help and version without reading files", () => {
    let reads = 0;
    const help = main(["--help", "missing.md"], {
      readFile(): string {
        reads += 1;
        return "";
      },
      writeStdout(text: string): void {
        assert.match(text, /Usage: r12-markdown-toc/);
        assert.match(text, /--check/);
        assert.match(text, /--format <name>/);
        assert.match(text, /--lint/);
        assert.match(text, /--json/);
        assert.match(text, /--dry-run/);
        assert.match(text, /^  --fix /m);
        assert.match(text, /--fix-links/);
        assert.match(text, /--check-links/);
        assert.match(text, /--strip/);
        assert.match(text, /--stdin/);
        assert.match(text, /--links-only/);
        assert.match(text, /--title <text>/);
        assert.match(text, /--output <file>/);
        assert.match(text, /--insert-after <text>/);
        assert.match(text, /--contents <text>/);
        assert.match(text, /--min-depth <N>/);
        assert.match(text, /--max-depth <N>/);
        assert.match(text, /--toc-style <name>/);
        assert.match(text, /--bullet <marker>/);
        assert.match(text, /--numbered/);
        assert.match(text, /--include <pattern>/);
        assert.match(text, /--exclude <pattern>/);
        assert.match(text, /--ignore-case/);
        assert.match(text, /--skip-details/);
        assert.match(text, /Repeated slugs end in -1/);
        assert.match(text, /out of date/);
      },
      writeStderr(): void {
        assert.fail("help should not write stderr");
      },
      writeFile(): void {
        assert.fail("help should not write a file");
      },
    });
    assert.equal(help, 0);
    assert.equal(reads, 0);
    const version = runCli(["--version"]);
    assert.equal(version.status, 0, version.stderr);
    assert.equal(version.stdout, `r12-markdown-toc ${VERSION}\n`);
  });

  test("rejects a bad invocation before reading files", () => {
    let reads = 0;
    let stderr = "";
    const code = main(["--check", "--stdout", "a.md"], {
      readFile(): string {
        reads += 1;
        return "";
      },
      writeStdout(): void {},
      writeStderr(text: string): void {
        stderr += text;
      },
      writeFile(): void {
        reads += 1;
      },
    });
    assert.equal(code, 1);
    assert.equal(reads, 0);
    assert.match(stderr, /--check cannot be combined with --stdout/);
    let dryReads = 0;
    let dryStderr = "";
    const dry = main(["--dry-run", "--check", "a.md"], {
      readFile(): string {
        dryReads += 1;
        return "";
      },
      writeStdout(): void {},
      writeStderr(text: string): void {
        dryStderr += text;
      },
      writeFile(): void {
        dryReads += 1;
      },
    });
    assert.equal(dry, 1);
    assert.equal(dryReads, 0);
    assert.match(dryStderr, /--dry-run cannot be combined with --check/);
    assert.equal(parseArgs(["--insert-after", "first", "--insert-after=<!-- toc -->", "a.md"]).insertAfter, "<!-- toc -->");
    assert.throws(() => parseArgs(["--dry-run=1", "a.md"]), /--dry-run does not take a value/);
    assert.throws(() => parseArgs(["--title", "Docs", "a.md"]), /--title requires --links-only/);
    assert.throws(() => parseArgs(["--links-only", "docs"]), /--links-only requires --output or --stdout/);
    assert.throws(() => parseArgs(["--links-only=1", "docs"]), /--links-only does not take a value/);
    assert.throws(() => parseArgs(["--lint=1", "a.md"]), /--lint does not take a value/);
    assert.throws(() => parseArgs(["--json", "a.md"]), /--json requires --lint/);
    assert.throws(() => parseArgs(["--lint", "--check", "a.md"]), /--lint cannot be combined with --check/);
    assert.throws(() => parseArgs(["--lint", "--stdout", "a.md"]), /--lint cannot be combined with --stdout/);
    assert.throws(() => parseArgs(["--lint", "--dry-run", "a.md"]), /--lint cannot be combined with --dry-run/);
    assert.throws(() => parseArgs(["--lint", "--links-only", "docs"]), /--lint cannot be combined with --links-only/);
    assert.throws(() => parseArgs(["--format", "json", "a.md"]), /--format requires --check/);
    assert.throws(() => parseArgs(["--format", "yaml", "a.md"]), /--format expects json or markdown, got yaml/);
    assert.equal(parseArgs(["--check", "--format", "markdown", "--format=json", "a.md"]).format, "json");
    assert.throws(() => parseArgs(["--fix=1", "a.md"]), /--fix does not take a value/);
    assert.throws(() => parseArgs(["--fix", "--check", "a.md"]), /--fix cannot be combined with --check/);
    assert.throws(() => parseArgs(["--fix", "--lint", "a.md"]), /--fix cannot be combined with --lint/);
    assert.throws(() => parseArgs(["--fix", "--stdout", "a.md"]), /--fix cannot be combined with --stdout/);
    assert.throws(() => parseArgs(["--fix", "--links-only", "--output", "index.md", "docs"]), /--fix cannot be combined with --links-only/);
    assert.throws(() => parseArgs(["--fix", "--fix-links", "a.md"]), /--fix cannot be combined with --fix-links/);
    assert.throws(() => parseArgs(["--stdin=1"]), /--stdin does not take a value/);
    assert.throws(() => parseArgs(["--stdin", "a.md"]), /pass files or --stdin, not both/);
    assert.throws(() => parseArgs(["--stdin", "--links-only", "--stdout"]), /--stdin cannot be combined with --links-only/);
    assert.throws(() => parseArgs(["--stdin", "--fix-links"]), /--stdin cannot be combined with --fix-links/);
    assert.throws(() => parseArgs(["--fix-links=1", "a.md"]), /--fix-links does not take a value/);
    assert.throws(() => parseArgs(["--fix-links", "--check", "a.md"]), /--fix-links cannot be combined with --check/);
    assert.equal(parseArgs(["--min-level", "2", "--max-level=3", "--max-depth", "1", "--max-depth=2", "a.md"]).maxDepth, 2);
    assert.equal(parseArgs([]).maxDepth, 6);
    assert.equal(parseArgs([]).minDepth, 1);
    assert.equal(parseArgs(["--min-depth", "3", "--min-depth=2", "--max-depth", "4", "a.md"]).minDepth, 2);
    assert.throws(() => parseArgs(["--min-depth", "4", "--max-depth", "2", "a.md"]), /--min-depth cannot be greater than --max-depth/);
    assert.throws(() => parseArgs(["--min-depth", "0", "a.md"]), /--min-depth expects an integer from 1 to 6, got 0/);
    let bad = "";
    const rejected = main(["--max-depth", "0", "a.md"], {
      readFile(): string {
        return "# A\n";
      },
      writeStdout(): void {},
      writeStderr(text: string): void {
        bad += text;
      },
      writeFile(): void {
        assert.fail("invalid --max-depth should not write");
      },
    });
    assert.equal(rejected, 1);
    assert.match(bad, /--max-depth expects an integer from 1 to 6, got 0/);
    let styleReads = 0;
    let style = "";
    const badStyle = main(["--toc-style", "ordered", "a.md"], {
      readFile(): string {
        styleReads += 1;
        return "# A\n";
      },
      writeStdout(): void {},
      writeStderr(text: string): void {
        style += text;
      },
      writeFile(): void {
        styleReads += 1;
      },
    });
    assert.equal(badStyle, 1);
    assert.equal(styleReads, 0);
    assert.match(style, /--toc-style expects bullets or numbers, got ordered/);
    const parsed = parseArgs(["--toc-style", "bullets", "--toc-style=numbers", "--include", "API", "--include=^Flags$", "--exclude", "Draft", "--exclude=^Old$", "a.md"]);
    assert.equal(parsed.tocStyle, "numbers");
    assert.equal(parsed.bullet, "1.");
    assert.deepEqual(parsed.include, ["API", "^Flags$"]);
    assert.deepEqual(parsed.exclude, ["Draft", "^Old$"]);
    assert.equal(parseArgs(["a.md"]).tocStyle, "bullets");
    assert.equal(parseArgs(["a.md"]).bullet, "-");
    assert.deepEqual(parseArgs(["a.md"]).include, []);
    assert.equal(parseArgs(["--bullet", "*", "--numbered", "a.md"]).bullet, "1.");
    assert.equal(parseArgs(["--numbered", "--bullet", "*", "a.md"]).bullet, "*");
    assert.equal(parseArgs(["--numbered", "--toc-style", "bullets", "a.md"]).bullet, "-");
    assert.equal(parseArgs(["--bullet=+", "a.md"]).bullet, "+");
    assert.equal(parseArgs(["--bullet", "1.", "a.md"]).tocStyle, "numbers");
    assert.throws(() => parseArgs(["--bullet", "star", "a.md"]), /--bullet expects -, \*, \+, or 1\., got star/);
    assert.throws(() => parseArgs(["--bullet"]), /missing value for --bullet/);
    assert.throws(() => parseArgs(["--numbered=yes", "a.md"]), /--numbered does not take a value/);
    assert.equal(parseArgs(["--contents", "## Contents", "--contents=**Contents**", "a.md"]).contents, "**Contents**");
    assert.throws(() => parseArgs(["--contents", "  ", "a.md"]), /--contents expects a non-empty single-line marker/);
    assert.throws(() => parseArgs(["--contents", "## Contents", "--links-only", "--stdout", "a.md"]), /--contents cannot be combined with --links-only/);
    assert.equal(parseArgs(["a.md"]).ignoreCase, false);
    assert.equal(parseArgs(["--ignore-case", "a.md"]).ignoreCase, true);
    assert.throws(() => parseArgs(["--ignore-case=yes", "a.md"]), /--ignore-case does not take a value/);
    assert.equal(parseArgs(["a.md"]).skipDetails, false);
    assert.equal(parseArgs(["--skip-details", "a.md"]).skipDetails, true);
    assert.throws(() => parseArgs(["--skip-details=yes", "a.md"]), /--skip-details does not take a value/);
    let bulletReads = 0;
    const badBullet = main(["--bullet", "star", "a.md"], {
      readFile(): string {
        bulletReads += 1;
        return "# A\n";
      },
      writeStdout(): void {},
      writeStderr(): void {},
      writeFile(): void {
        bulletReads += 1;
      },
    });
    assert.equal(badBullet, 1);
    assert.equal(bulletReads, 0);
  });

  test("--check reports a stale file and leaves it unchanged", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const path = join(directory, "notes.md");
      const original = "# Title\n\n## Section\n";
      writeFileSync(path, original);
      const stale = runCli(["--check", path]);
      assert.equal(stale.status, 1);
      assert.equal(stale.stdout, "");
      assert.equal(stale.stderr, `${path}: table of contents is out of date\n`);
      assert.equal(readFileSync(path, "utf8"), original);

      const updated = runCli([path]);
      assert.equal(updated.status, 0, updated.stderr);
      assert.equal(updated.stdout, `updated ${path}\n`);
      assert.equal(readFileSync(path, "utf8"), updateMarkdown(original).markdown);

      const current = runCli(["--check", path]);
      assert.equal(current.status, 0, current.stderr);
      assert.equal(current.stdout, "");
      assert.equal(current.stderr, "");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("updates each fixture to its expected document", () => {
    for (const name of ["guide", "setext", "duplicates", "fenced", "nested", "no-headings", "front-matter"]) {
      const input = readFileSync(join(fixturesDir, `${name}.md`), "utf8");
      const expected = readFileSync(join(expectedDir, `${name}.md`), "utf8");
      const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
      try {
        const copy = join(directory, `${name}.md`);
        writeFileSync(copy, input);
        const result = runCli([copy]);
        assert.equal(result.status, 0, `${name}: ${result.stderr}`);
        assert.equal(readFileSync(copy, "utf8"), expected, name);
        const again = runCli(["--check", copy]);
        assert.equal(again.status, 0, again.stderr);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  });

  test("checks the current fixture and rejects the stale one", () => {
    const currentPath = join(fixturesDir, "current.md");
    const stalePath = join(fixturesDir, "stale.md");
    const currentBefore = readFileSync(currentPath, "utf8");
    const staleBefore = readFileSync(stalePath, "utf8");
    const clean = runCli(["--check", currentPath]);
    assert.equal(clean.status, 0, clean.stderr);
    const dirty = runCli(["--check", currentPath, stalePath]);
    assert.equal(dirty.status, 1);
    assert.equal(dirty.stderr, `${stalePath}: table of contents is out of date\n`);
    assert.equal(readFileSync(currentPath, "utf8"), currentBefore);
    assert.equal(readFileSync(stalePath, "utf8"), staleBefore);
  });

  test("fails on a missing path and a directory", () => {
    const missing = runCli(["does-not-exist.md"], packageRoot);
    assert.equal(missing.status, 1);
    assert.equal(missing.stderr, "r12-markdown-toc: input file not found: does-not-exist.md\n");
    const directory = runCli([fixturesDir]);
    assert.equal(directory.status, 1);
    assert.match(directory.stderr, /input file is a directory:/);
  });

  test("--max-depth limits the nested fixture without editing it", () => {
    const nested = join(fixturesDir, "nested.md");
    const source = readFileSync(nested, "utf8");
    const result = runCli(["--max-depth", "2", "--stdout", nested]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, updateMarkdown(source, { maxDepth: 2 }).markdown);
    assert.match(result.stdout, /\[Two\]\(#two\)/);
    assert.match(result.stdout, /\[Two again\]\(#two-again\)/);
    assert.doesNotMatch(result.stdout, /#three/);
    assert.equal(readFileSync(nested, "utf8"), source);
    const below = runCli(["--min-depth", "2", "--max-depth", "2", "--stdout", nested]);
    assert.equal(below.status, 0, below.stderr);
    assert.equal(below.stdout, updateMarkdown(source, { minDepth: 2, maxDepth: 2 }).markdown);
    assert.match(below.stdout, /\[Two\]\(#two\)/);
    assert.match(below.stdout, /\[Two again\]\(#two-again\)/);
    assert.doesNotMatch(below.stdout, /\[One\]/);
    assert.doesNotMatch(below.stdout, /#three/);
    assert.equal(readFileSync(nested, "utf8"), source);
  });

  test("--dry-run prints the diff and --insert-after places the list", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const path = join(directory, "notes.md");
      const original = "# Title\n\nIntro.\n\n<!-- insert-toc -->\n\n## Section\n";
      writeFileSync(path, original);
      const preview = runCli(["--dry-run", "--insert-after", "<!-- insert-toc -->", path]);
      assert.equal(preview.status, 0, preview.stderr);
      assert.equal(preview.stderr, "");
      assert.ok(preview.stdout.startsWith(`--- ${path}\n+++ ${path}\n`));
      assert.match(preview.stdout, /\n\+<!-- r12-markdown-toc:start -->\n/);
      assert.match(preview.stdout, /\n\+ {2}- \[Section\]\(#section\)\n/);
      assert.equal(readFileSync(path, "utf8"), original);

      const applied = runCli(["--insert-after", "<!-- insert-toc -->", path]);
      assert.equal(applied.status, 0, applied.stderr);
      assert.equal(readFileSync(path, "utf8"), updateMarkdown(original, { insertAfter: "<!-- insert-toc -->" }).markdown);
      const again = runCli(["--dry-run", path]);
      assert.equal(again.status, 0, again.stderr);
      assert.equal(again.stdout, "");
      assert.equal(again.stderr, "");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--toc-style numbers and --exclude change the printed list", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const path = join(directory, "notes.md");
      const original = "# Keep\n\n## Draft\n\n## Public\n";
      writeFileSync(path, original);
      const result = runCli(["--stdout", "--toc-style", "numbers", "--exclude", "^Draft$", path]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, updateMarkdown(original, { tocStyle: "numbers", exclude: ["^Draft$"] }).markdown);
      assert.match(result.stdout, /1\. \[Keep\]\(#keep\)/);
      assert.match(result.stdout, /1\. \[Public\]\(#public\)/);
      assert.doesNotMatch(result.stdout, /\[Draft\]/);
      assert.equal(readFileSync(path, "utf8"), original);
      const api = "# API\n\n## Internal API\n\n## Public\n\n### Flags\n";
      writeFileSync(path, api);
      const picked = runCli(["--stdout", "--include", "^API$", "--include", "Flags", "--exclude", "Internal", path]);
      assert.equal(picked.status, 0, picked.stderr);
      assert.equal(
        picked.stdout,
        updateMarkdown(api, { include: ["^API$", "Flags"], exclude: ["Internal"] }).markdown,
      );
      assert.match(picked.stdout, /\[API\]\(#api\)/);
      assert.match(picked.stdout, /\[Flags\]\(#flags\)/);
      assert.doesNotMatch(picked.stdout, /\[Internal/);
      assert.doesNotMatch(picked.stdout, /\[Public\]/);
      assert.equal(readFileSync(path, "utf8"), api);
      const folded = runCli(["--stdout", "--ignore-case", "--include", "^api$", "--exclude", "internal", path]);
      assert.equal(folded.status, 0, folded.stderr);
      assert.equal(
        folded.stdout,
        updateMarkdown(api, { ignoreCase: true, include: ["^api$"], exclude: ["internal"] }).markdown,
      );
      assert.match(folded.stdout, /\[API\]\(#api\)/);
      assert.doesNotMatch(folded.stdout, /\[Internal/);
      assert.equal(readFileSync(path, "utf8"), api);
      const nested = "# One\n\n## Two\n\n### Three\n";
      writeFileSync(path, nested);
      const starred = runCli(["--stdout", "--bullet", "*", path]);
      assert.equal(starred.status, 0, starred.stderr);
      assert.equal(starred.stdout, updateMarkdown(nested, { bullet: "*" }).markdown);
      assert.match(starred.stdout, /\* \[One\]\(#one\)/);
      assert.match(starred.stdout, / {2}\* \[Two\]\(#two\)/);
      const ordered = runCli(["--stdout", "--numbered", "--min-depth", "2", path]);
      assert.equal(ordered.status, 0, ordered.stderr);
      assert.equal(ordered.stdout, updateMarkdown(nested, { bullet: "1.", minDepth: 2 }).markdown);
      assert.match(ordered.stdout, /^1\. \[Two\]\(#two\)/m);
      assert.doesNotMatch(ordered.stdout, /\[One\]/);
      assert.equal(readFileSync(path, "utf8"), nested);
      const labeled = runCli(["--stdout", "--contents", "## Contents", path]);
      assert.equal(labeled.status, 0, labeled.stderr);
      assert.equal(labeled.stdout, updateMarkdown(nested, { contents: "## Contents" }).markdown);
      assert.match(labeled.stdout, /## Contents\n\n- \[One\]\(#one\)/);
      assert.doesNotMatch(labeled.stdout, /\[Contents\]/);
      const written = runCli(["--contents", "## Contents", path]);
      assert.equal(written.status, 0, written.stderr);
      const text = readFileSync(path, "utf8");
      assert.match(text, /## Contents/);
      const current = runCli(["--check", "--contents", "## Contents", path]);
      assert.equal(current.status, 0, current.stderr);
      const stale = runCli(["--check", "--contents", "**Contents**", path]);
      assert.equal(stale.status, 1);
      assert.match(stale.stderr, /table of contents is out of date/);
      assert.equal(readFileSync(path, "utf8"), text);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--max-depth rewrites the list and --check uses that depth", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const path = join(directory, "notes.md");
      writeFileSync(path, "# Notes\n\n## Section\n\n### Detail\n");
      const updated = runCli(["--max-depth", "1", path]);
      assert.equal(updated.status, 0, updated.stderr);
      const text = readFileSync(path, "utf8");
      assert.match(text, /- \[Notes\]\(#notes\)/);
      assert.doesNotMatch(text, /\[Section\]/);
      assert.doesNotMatch(text, /\[Detail\]/);
      const current = runCli(["--check", "--max-depth", "1", path]);
      assert.equal(current.status, 0, current.stderr);
      assert.equal(current.stderr, "");
      const deeper = runCli(["--check", "--max-depth", "2", path]);
      assert.equal(deeper.status, 1);
      assert.equal(deeper.stderr, `${path}: table of contents is out of date\n`);
      assert.equal(readFileSync(path, "utf8"), text);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("rejects a missing or out-of-range --max-depth before reading a file", () => {
    const cases: Array<[string[], RegExp]> = [
      [["--max-depth"], /missing value for --max-depth/],
      [["--max-depth="], /missing value for --max-depth/],
      [["--max-depth", "--stdout", "a.md"], /missing value for --max-depth/],
      [["--max-depth", "7", "a.md"], /--max-depth expects an integer from 1 to 6, got 7/],
      [["--max-depth=1.5", "a.md"], /--max-depth expects an integer from 1 to 6, got 1.5/],
    ];
    for (const [args, pattern] of cases) {
      const result = runCli(args);
      assert.equal(result.status, 1, args.join(" "));
      assert.match(result.stderr, pattern);
    }
  });

  test("--links-only writes a titled index for a folder and can check it", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const docs = join(directory, "docs");
      const nested = join(docs, "nested");
      mkdirSync(nested, { recursive: true });
      writeFileSync(join(docs, "b.md"), "# Beta\n\n## Later\n");
      writeFileSync(join(docs, "a.md"), "# Alpha\n\n## First\n");
      writeFileSync(join(nested, "skip.md"), "# Nested\n");
      writeFileSync(join(docs, "index.md"), "stale\n");
      const index = join(docs, "index.md");
      const preview = runCli(["--links-only", "--title", "Docs", "--output", index, "--dry-run", docs]);
      assert.equal(preview.status, 0, preview.stderr);
      assert.match(preview.stdout, /^-stale$/m);
      assert.match(preview.stdout, /^\+# Docs$/m);
      assert.equal(readFileSync(join(docs, "a.md"), "utf8"), "# Alpha\n\n## First\n");
      assert.equal(readFileSync(index, "utf8"), "stale\n");

      const written = runCli(["--links-only", "--title", "Docs", "--output", index, docs]);
      assert.equal(written.status, 0, written.stderr);
      assert.equal(written.stdout, `updated ${index}\n`);
      const expected = [
        "# Docs",
        "",
        "- [Alpha](a.md)",
        "  - [First](a.md#first)",
        "- [Beta](b.md)",
        "  - [Later](b.md#later)",
        "",
      ].join("\n");
      assert.equal(readFileSync(index, "utf8"), expected);
      const clean = runCli(["--links-only", "--title", "Docs", "--output", index, "--check", docs]);
      assert.equal(clean.status, 0, clean.stderr);
      const stale = runCli(["--links-only", "--title", "Other", "--output", index, "--check", docs]);
      assert.equal(stale.status, 1);
      assert.equal(stale.stderr, `${index}: index is out of date\n`);
      assert.equal(readFileSync(index, "utf8"), expected);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--lint reports skipped levels, empty headings, and duplicate titles", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const docs = join(directory, "docs");
      mkdirSync(join(docs, "nested"), { recursive: true });
      const alpha = join(docs, "a.md");
      const beta = join(docs, "b.md");
      writeFileSync(alpha, "# Shared\n\n### Jump\n\n#\n");
      writeFileSync(beta, "# Shared\n");
      writeFileSync(join(docs, "nested", "c.md"), "# Shared\n");
      writeFileSync(join(docs, "notes.txt"), "# Shared\n");
      const reported = runCli(["--lint", docs]);
      assert.equal(reported.status, 1);
      assert.equal(reported.stdout, "");
      assert.equal(
        reported.stderr,
        [
          `${alpha}:1: duplicate title: Shared (also ${beta}:1)`,
          `${alpha}:3: skipped heading level: h1 to h3 skips h2`,
          `${alpha}:5: empty heading`,
          `${beta}:1: duplicate title: Shared (also ${alpha}:1)`,
          "",
        ].join("\n"),
      );
      assert.equal(readFileSync(alpha, "utf8"), "# Shared\n\n### Jump\n\n#\n");
      const json = runCli(["--lint", "--json", docs]);
      assert.equal(json.status, 1);
      assert.equal(json.stderr, "");
      assert.deepEqual(JSON.parse(json.stdout), [
        {
          file: alpha,
          line: 1,
          rule: "duplicate-title",
          message: `duplicate title: Shared (also ${beta}:1)`,
        },
        {
          file: alpha,
          line: 3,
          rule: "skipped-heading-level",
          message: "skipped heading level: h1 to h3 skips h2",
        },
        { file: alpha, line: 5, rule: "empty-heading", message: "empty heading" },
        {
          file: beta,
          line: 1,
          rule: "duplicate-title",
          message: `duplicate title: Shared (also ${alpha}:1)`,
        },
      ]);
      const repeated = join(directory, "repeat.md");
      writeFileSync(repeated, "# Notes\n\n## Notes\n\n## Other\n");
      const duplicates = runCli(["--lint", repeated]);
      assert.equal(duplicates.status, 1);
      assert.equal(
        duplicates.stderr,
        [
          `${repeated}:1: duplicate heading: Notes (also 3)`,
          `${repeated}:3: duplicate heading: Notes (also 1)`,
          "",
        ].join("\n"),
      );
      assert.equal(readFileSync(repeated, "utf8"), "# Notes\n\n## Notes\n\n## Other\n");
      const clean = runCli(["--lint", "--json", beta]);
      assert.equal(clean.status, 0, clean.stderr);
      assert.equal(clean.stdout, "[]\n");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--check --format reports which files are out of date and why", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const notes = join(directory, "notes.md");
      const original = "# Title\n\n## Section\n";
      writeFileSync(notes, original);
      const stalePath = join(fixturesDir, "stale.md");
      const staleBefore = readFileSync(stalePath, "utf8");
      const currentPath = join(fixturesDir, "current.md");
      const json = runCli(["--check", "--format", "json", currentPath, notes, stalePath]);
      assert.equal(json.status, 1);
      assert.equal(json.stderr, "");
      const reports = JSON.parse(json.stdout) as Array<{ file: string; reason: string; message: string; details: string[] }>;
      assert.deepEqual(
        reports.map((report) => report.file),
        [notes, stalePath],
      );
      assert.equal(reports[0]?.reason, "missing");
      assert.equal(reports[0]?.message, "table of contents is missing");
      assert.deepEqual(reports[0]?.details, ["missing entry: - [Title](#title)", "missing entry:   - [Section](#section)"]);
      assert.equal(reports[1]?.reason, "mismatch");
      assert.equal(reports[1]?.message, "table of contents does not match the headings");
      assert.ok(reports[1]?.details.includes("unexpected entry: - [Missing](#missing)"));
      assert.ok(reports[1]?.details.includes("missing entry: - [Guide](#guide)"));
      assert.equal(readFileSync(notes, "utf8"), original);
      assert.equal(readFileSync(stalePath, "utf8"), staleBefore);

      const markdown = runCli(["--check", "--format", "markdown", notes]);
      assert.equal(markdown.status, 1);
      assert.equal(markdown.stderr, "");
      assert.match(markdown.stdout, new RegExp(`^## ${notes.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n`));
      assert.match(markdown.stdout, /table of contents is missing/);
      assert.match(markdown.stdout, /missing entry: - \[Title\]\(#title\)/);
      const current = runCli(["--check", "--format", "json", currentPath]);
      assert.equal(current.status, 0, current.stderr);
      assert.equal(current.stdout, "[]\n");

      const index = join(directory, "index.md");
      writeFileSync(index, "stale\n");
      const indexReport = runCli(["--links-only", "--check", "--format", "json", "--title", "Docs", "--output", index, notes]);
      assert.equal(indexReport.status, 1);
      assert.equal(indexReport.stderr, "");
      const indexJson = JSON.parse(indexReport.stdout) as Array<{ file: string; message: string; details: string[] }>;
      assert.equal(indexJson[0]?.file, index);
      assert.equal(indexJson[0]?.message, "index does not match");
      assert.ok(indexJson[0]?.details.includes("unexpected line: stale"));
      assert.equal(readFileSync(notes, "utf8"), original);
      assert.equal(readFileSync(index, "utf8"), "stale\n");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--fix repairs skipped levels and --dry-run prints the diff", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const path = join(directory, "notes.md");
      const original = "# Title\n\n### Jump\n\n##### Wide\n\n```\n### Hidden\n```\n";
      const repaired = "# Title\n\n## Jump\n\n### Wide\n\n```\n### Hidden\n```\n";
      writeFileSync(path, original);
      const preview = runCli(["--fix", "--dry-run", path]);
      assert.equal(preview.status, 0, preview.stderr);
      assert.equal(preview.stderr, "");
      assert.ok(preview.stdout.startsWith(`--- ${path}\n+++ ${path}\n`));
      assert.match(preview.stdout, /\n-### Jump\n\+## Jump\n/);
      assert.match(preview.stdout, /\n-##### Wide\n\+### Wide\n/);
      assert.doesNotMatch(preview.stdout, /[-+]### Hidden/);
      assert.equal(readFileSync(path, "utf8"), original);

      const applied = runCli(["--fix", path]);
      assert.equal(applied.status, 0, applied.stderr);
      assert.equal(applied.stdout, `updated ${path}\n`);
      assert.equal(readFileSync(path, "utf8"), repaired);
      const again = runCli(["--fix", path]);
      assert.equal(again.status, 0, again.stderr);
      assert.equal(again.stdout, "");
      assert.equal(readFileSync(path, "utf8"), repaired);

      const lint = runCli(["--lint", path]);
      assert.equal(lint.status, 0, lint.stderr);
      assert.equal(lint.stderr, "");

      const tocPreview = runCli(["--dry-run", path]);
      assert.equal(tocPreview.status, 0, tocPreview.stderr);
      assert.match(tocPreview.stdout, /<!-- r12-markdown-toc:start -->/);
      assert.equal(readFileSync(path, "utf8"), repaired);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--fix-links rewrites broken heading links and reports them", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const path = join(directory, "notes.md");
      const original = ["# Install", "", "See [docs](#instal) and [web](https://example.com#instal).", "", "```", "[skip](#instal)", "```", ""].join("\n");
      writeFileSync(path, original);
      const result = runCli(["--fix-links", path]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, `${path}:3: #instal -> #install\n`);
      const updated = readFileSync(path, "utf8");
      assert.equal(updated, ["# Install", "", "See [docs](#install) and [web](https://example.com#instal).", "", "```", "[skip](#instal)", "```", ""].join("\n"));
      assert.doesNotMatch(updated, /r12-markdown-toc:start/);
      const again = runCli(["--fix-links", path]);
      assert.equal(again.status, 0, again.stderr);
      assert.equal(again.stdout, "");
      assert.equal(readFileSync(path, "utf8"), updated);
      writeFileSync(path, original);
      const checked = runCli(["--check-links", path]);
      assert.equal(checked.status, 1);
      assert.equal(checked.stdout, "");
      assert.equal(checked.stderr, `${path}:3: #instal -> #install\n`);
      assert.equal(readFileSync(path, "utf8"), original);
      const piped = runCli(["--check-links", "--stdin"], undefined, "# Install\n\nSee [docs](#instal).\n");
      assert.equal(piped.status, 1);
      assert.equal(piped.stdout, "");
      assert.equal(piped.stderr, "stdin:3: #instal -> #install\n");
      const clean = runCli(["--check-links", "--stdin"], undefined, "# Install\n\nSee [docs](#install).\n");
      assert.equal(clean.status, 0, clean.stderr);
      assert.equal(clean.stderr, "");
      assert.throws(() => parseArgs(["--check-links", "--fix-links", "a.md"]), /--check-links cannot be combined with --fix-links/);
      assert.throws(() => parseArgs(["--check-links=yes", "a.md"]), /--check-links does not take a value/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--strip removes the table of contents without inserting a new one", () => {
    const directory = mkdtempSync(join(tmpdir(), "r12-markdown-toc-"));
    try {
      const path = join(directory, "notes.md");
      const original = [
        "# Title",
        "",
        "<!-- r12-markdown-toc:start -->",
        "- [Title](#title)",
        "<!-- r12-markdown-toc:end -->",
        "",
        "## Section",
        "",
      ].join("\n");
      writeFileSync(path, original);
      const preview = runCli(["--strip", "--dry-run", path]);
      assert.equal(preview.status, 0, preview.stderr);
      assert.match(preview.stdout, /^-<!-- r12-markdown-toc:start -->/m);
      assert.equal(readFileSync(path, "utf8"), original);
      const checked = runCli(["--strip", "--check", path]);
      assert.equal(checked.status, 1);
      assert.equal(checked.stderr, `${path}: table of contents is present\n`);
      assert.equal(readFileSync(path, "utf8"), original);
      const removed = runCli(["--strip", path]);
      assert.equal(removed.status, 0, removed.stderr);
      assert.equal(removed.stdout, `updated ${path}\n`);
      assert.equal(readFileSync(path, "utf8"), ["# Title", "", "## Section", ""].join("\n"));
      const again = runCli(["--strip", path]);
      assert.equal(again.status, 0, again.stderr);
      assert.equal(again.stdout, "");
      assert.equal(readFileSync(path, "utf8"), ["# Title", "", "## Section", ""].join("\n"));
      assert.throws(() => parseArgs(["--strip=yes", "a.md"]), /--strip does not take a value/);
      assert.throws(() => parseArgs(["--strip", "--lint", "a.md"]), /--strip cannot be combined with --lint/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--stdin reads one document and can check, lint, and fix it", () => {
    const original = "# Title\n\n## Section\n";
    let reads = 0;
    let stdout = "";
    const code = main(["--stdin"], {
      readFile(): string {
        reads += 1;
        return "";
      },
      readStdin(): string {
        return original;
      },
      writeStdout(text: string): void {
        stdout += text;
      },
      writeStderr(): void {
        assert.fail("stdin update should not write stderr");
      },
      writeFile(): void {
        assert.fail("stdin update should not write a file");
      },
    });
    assert.equal(code, 0);
    assert.equal(reads, 0);
    assert.equal(stdout, updateMarkdown(original).markdown);

    const updated = runCli(["--stdin"], undefined, original);
    assert.equal(updated.status, 0, updated.stderr);
    assert.equal(updated.stdout, updateMarkdown(original).markdown);
    const stale = runCli(["--check", "--stdin"], undefined, original);
    assert.equal(stale.status, 1);
    assert.equal(stale.stdout, "");
    assert.equal(stale.stderr, "standard input: table of contents is out of date\n");
    const current = runCli(["--check", "--stdin"], undefined, updated.stdout);
    assert.equal(current.status, 0, current.stderr);
    assert.equal(current.stdout, "");
    const json = runCli(["--check", "--format", "json", "--stdin"], undefined, original);
    assert.equal(json.status, 1);
    assert.equal(json.stderr, "");
    const reports = JSON.parse(json.stdout) as Array<{ file: string; reason: string }>;
    assert.equal(reports[0]?.file, "stdin");
    assert.equal(reports[0]?.reason, "missing");
    const diff = runCli(["--dry-run", "--stdin"], undefined, original);
    assert.equal(diff.status, 0, diff.stderr);
    assert.ok(diff.stdout.startsWith("--- stdin\n+++ stdin\n"));
    const placed = runCli(["--stdin", "--insert-after", "Intro."], undefined, "# Title\n\nIntro.\n\n## Section\n");
    assert.equal(placed.status, 0, placed.stderr);
    assert.equal(
      placed.stdout,
      updateMarkdown("# Title\n\nIntro.\n\n## Section\n", { insertAfter: "Intro." }).markdown,
    );
    const lint = runCli(["--lint", "--stdin"], undefined, "# Title\n\n### Jump\n");
    assert.equal(lint.status, 1);
    assert.equal(lint.stdout, "");
    assert.equal(lint.stderr, "stdin:3: skipped heading level: h1 to h3 skips h2\n");
    const fixed = runCli(["--fix", "--stdin"], undefined, "# Title\n\n### Jump\n");
    assert.equal(fixed.status, 0, fixed.stderr);
    assert.equal(fixed.stdout, "# Title\n\n## Jump\n");
    const fixDiff = runCli(["--fix", "--dry-run", "--stdin"], undefined, "# Title\n\n### Jump\n");
    assert.equal(fixDiff.status, 0, fixDiff.stderr);
    assert.match(fixDiff.stdout, /^--- stdin\n\+\+\+ stdin\n/);
    assert.match(fixDiff.stdout, /\n-### Jump\n\+## Jump\n/);
    const binary = runCli(["--stdin"], undefined, "# Title\n\0");
    assert.equal(binary.status, 1);
    assert.equal(binary.stderr, "r12-markdown-toc: binary standard input\n");
    const missing = runCli([]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Pass a file or --stdin/);
  });

  test("the readme table of contents is current", () => {
    const result = runCli(["--check", "README.md"], packageRoot);
    assert.equal(result.status, 0, result.stderr);
  });
});

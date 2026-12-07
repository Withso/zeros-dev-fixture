import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { VERSION, main, parseArgs } from "../src/cli.ts";
import { DEFAULT_END, DEFAULT_START, updateMarkdown } from "../src/toc.ts";

const cliPath = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const fixturesDir = join(packageRoot, "fixtures");
const expectedDir = join(fixturesDir, "expected");

interface CommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runCli(args: readonly string[], cwd?: string, input?: string): CommandResult {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    input,
    encoding: "utf8",
    timeout: 15_000,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: `${result.stderr ?? ""}${result.error?.message ?? ""}`,
  };
}

interface Written {
  path: string;
  text: string;
}

interface Captured {
  code: number;
  stdout: string;
  stderr: string;
  reads: string[];
  stdinReads: number;
  written: Written[];
}

function capture(argv: readonly string[], files: Record<string, string>, stdin = ""): Captured {
  let stdout = "";
  let stderr = "";
  const reads: string[] = [];
  let stdinReads = 0;
  const written: Written[] = [];
  const code = main(argv, {
    readFile(filePath: string): string {
      reads.push(filePath);
      if (!Object.hasOwn(files, filePath)) {
        const error = new Error(`ENOENT: no such file or directory, open '${filePath}'`);
        Object.assign(error, { code: "ENOENT" });
        throw error;
      }
      return files[filePath] ?? "";
    },
    readStdin(): string {
      stdinReads += 1;
      return stdin;
    },
    writeStdout(text: string): void {
      stdout += text;
    },
    writeStderr(text: string): void {
      stderr += text;
    },
    writeFile(filePath: string, text: string): void {
      written.push({ path: filePath, text });
    },
  });
  return { code, stdout, stderr, reads, stdinReads, written };
}

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "r8-markdown-toc-"));
}

describe("argument parsing", () => {
  test("shows help without reading files", () => {
    for (const argv of [
      ["--help"],
      ["-h"],
      ["missing.md", "--help"],
      ["--min-level", "9", "--help"],
    ]) {
      const result = capture(argv, {});
      assert.equal(result.code, 0, argv.join(" "));
      assert.equal(result.reads.length, 0);
      assert.equal(result.stdinReads, 0);
      assert.equal(result.stderr, "");
      assert.match(result.stdout, /Usage: r8-markdown-toc/);
      assert.match(result.stdout, /--check/);
      assert.match(result.stdout, /--lint/);
      assert.match(result.stdout, /empty heading/);
      assert.match(result.stdout, /skipped heading level/);
      assert.match(result.stdout, /--stdout/);
      assert.match(result.stdout, /--format <name>/);
      assert.match(result.stdout, /--format json/);
      assert.match(result.stdout, /--min-level <N>/);
      assert.match(result.stdout, /--max-level <N>/);
      assert.match(result.stdout, /--min-depth <N>/);
      assert.match(result.stdout, /--max-depth <N>/);
      assert.match(result.stdout, /--numbered/);
      assert.match(result.stdout, /--exclude <pattern>/);
      assert.match(result.stdout, /--bullet <marker>/);
      assert.match(result.stdout, /joined with spaces/);
      assert.match(result.stdout, /Repeated slugs end in -1/);
      assert.match(result.stdout, /--skip-title/);
      assert.match(result.stdout, /--start <text>/);
      assert.match(result.stdout, /--end <text>/);
      assert.match(result.stdout, /--stdin/);
      assert.match(result.stdout, /--version/);
      assert.match(result.stdout, /out of date/);
      assert.match(result.stdout, new RegExp(DEFAULT_START.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    }
  });

  test("prints the package version and does not read files", () => {
    const result = capture(["--version", "missing.md"], {});
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.reads.length, 0);
    assert.equal(result.stdout, `r8-markdown-toc ${VERSION}\n`);

    const helped = capture(["--help", "--version"], {});
    assert.equal(helped.code, 0);
    assert.match(helped.stdout, /Usage: r8-markdown-toc/);

    const asFile = parseArgs(["--", "--version"]);
    assert.equal(asFile.version, false);
    assert.deepEqual(asFile.files, ["--version"]);

    const direct = runCli(["--version"]);
    assert.equal(direct.status, 0, direct.stderr);
    assert.equal(direct.stderr, "");
    assert.equal(direct.stdout, `r8-markdown-toc ${VERSION}\n`);
  });

  test("requires an input file", () => {
    const result = capture([], {});
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /no input files/);
    assert.equal(result.reads.length, 0);
  });

  test("rejects unknown options and bad values before reading files", () => {
    const cases: Array<readonly [readonly string[], RegExp]> = [
      [["--verbose"], /unknown option: --verbose/],
      [["--check=yes"], /--check does not take a value/],
      [["--lint=1"], /--lint does not take a value/],
      [["--lint", "--check"], /--lint cannot be combined with --check/],
      [["--lint", "--stdout"], /--lint cannot be combined with --stdout/],
      [["--lint", "--format", "json"], /--lint cannot be combined with --format json/],
      [["--stdout=1"], /--stdout does not take a value/],
      [["--stdin=1"], /--stdin does not take a value/],
      [["--format"], /missing value for --format/],
      [["--format="], /missing value for --format/],
      [["--format", "--stdin"], /missing value for --format/],
      [["--format", "yaml"], /--format expects markdown or json, got yaml/],
      [["--skip-title=1"], /--skip-title does not take a value/],
      [["--version=1"], /--version does not take a value/],
      [["--help=1"], /--help does not take a value/],
      [["--min-level"], /missing value for --min-level/],
      [["--min-level="], /missing value for --min-level/],
      [["--min-level", "--check"], /missing value for --min-level/],
      [["--min-level", "0"], /--min-level expects an integer from 1 to 6, got 0/],
      [["--max-level", "7"], /--max-level expects an integer from 1 to 6, got 7/],
      [["--max-level=1.5"], /--max-level expects an integer from 1 to 6, got 1.5/],
      [["--max-depth"], /missing value for --max-depth/],
      [["--max-depth="], /missing value for --max-depth/],
      [["--max-depth", "--stdout"], /missing value for --max-depth/],
      [["--max-depth", "0"], /--max-depth expects an integer from 1 to 6, got 0/],
      [["--max-depth", "7"], /--max-depth expects an integer from 1 to 6, got 7/],
      [["--max-depth=1.5"], /--max-depth expects an integer from 1 to 6, got 1.5/],
      [["--min-depth"], /missing value for --min-depth/],
      [["--min-depth="], /missing value for --min-depth/],
      [["--min-depth", "--numbered"], /missing value for --min-depth/],
      [["--min-depth", "0"], /--min-depth expects an integer from 1 to 6, got 0/],
      [["--min-depth", "7"], /--min-depth expects an integer from 1 to 6, got 7/],
      [["--min-depth", "4", "--max-depth", "2"], /--min-depth cannot be greater than --max-depth/],
      [["--numbered=yes"], /--numbered does not take a value/],
      [["--exclude"], /missing value for --exclude/],
      [["--exclude="], /missing value for --exclude/],
      [["--exclude", "--stdout"], /missing value for --exclude/],
      [["--exclude", "["], /exclude pattern is not a valid regular expression: \[/],
      [["--min-level", "5", "--max-level", "2"], /--min-level cannot be greater than --max-level/],
      [["--bullet"], /missing value for --bullet/],
      [["--bullet", "star"], /--bullet expects -, \*, \+, or 1\., got star/],
      [["--start"], /missing value for --start/],
      [["--start", "   "], /--start expects a non-empty single-line marker/],
      [["--end="], /missing value for --end/],
      [["--start", "SAME", "--end", "SAME"], /--start and --end must be different/],
      [["--check", "--stdout"], /--check cannot be combined with --stdout/],
      [["--stdin", "a.md"], /pass files or --stdin, not both/],
    ];
    for (const [argv, pattern] of cases) {
      const result = capture(argv, { "a.md": "# A\n" });
      assert.equal(result.code, 1, argv.join(" "));
      assert.equal(result.reads.length, 0, argv.join(" "));
      assert.equal(result.stdinReads, 0, argv.join(" "));
      assert.equal(result.stdout, "", argv.join(" "));
      assert.match(result.stderr, pattern, argv.join(" "));
    }
  });

  test("accepts flags in either form and keeps the last value", () => {
    const parsed = parseArgs([
      "chapter.md",
      "--min-level",
      "1",
      "--min-level=3",
      "--max-level",
      "6",
      "--max-level=4",
      "--max-depth",
      "1",
      "--max-depth=4",
      "--min-depth",
      "1",
      "--min-depth=2",
      "--bullet",
      "*",
      "--numbered",
      "--exclude",
      "Draft",
      "--exclude=^Old$",
      "--bullet",
      "*",
      "--bullet=+",
      "--start",
      "A",
      "--start=B",
      "--end",
      "C",
      "--end=D",
      "--skip-title",
      "--format",
      "json",
      "--format=markdown",
      "--stdout",
      "--",
      "--check",
    ]);
    assert.equal(parsed.help, false);
    assert.equal(parsed.check, false);
    assert.equal(parsed.stdout, true);
    assert.equal(parsed.format, "markdown");
    assert.equal(parseArgs(["--format", "json"]).format, "json");
    assert.equal(parseArgs(["note.md"]).format, "markdown");
    assert.equal(parsed.skipTitle, true);
    assert.equal(parsed.minLevel, 3);
    assert.equal(parsed.maxLevel, 4);
    assert.equal(parsed.minDepth, 2);
    assert.equal(parsed.maxDepth, 4);
    assert.equal(parseArgs(["--bullet", "*", "--numbered"]).bullet, "1.");
    assert.equal(parseArgs(["--numbered", "--bullet", "*"]).bullet, "*");
    assert.equal(parseArgs(["note.md"]).minDepth, 1);
    assert.deepEqual(parsed.exclude, ["Draft", "^Old$"]);
    assert.equal(parsed.bullet, "+");
    assert.equal(parsed.startMarker, "B");
    assert.equal(parsed.endMarker, "D");
    assert.deepEqual(parsed.files, ["chapter.md", "--check"]);
    assert.equal(parseArgs(["--bullet", "-"]).bullet, "-");
    assert.equal(parseArgs(["--bullet=1."]).bullet, "1.");
    assert.equal(parseArgs(["note.md"]).minLevel, 1);
    assert.equal(parseArgs(["note.md"]).maxLevel, 6);
    assert.equal(parseArgs(["note.md"]).maxDepth, 6);
    assert.deepEqual(parseArgs(["note.md"]).exclude, []);
    assert.equal(parseArgs(["note.md"]).startMarker, DEFAULT_START);
    assert.equal(parseArgs(["note.md"]).endMarker, DEFAULT_END);
    assert.deepEqual(parseArgs(["-"]).files, ["-"]);
  });
});

describe("updating and checking", () => {
  test("writes only files that change and reports them", () => {
    const current = updateMarkdown("# A\n").markdown;
    const result = capture(["a.md", "b.md"], { "a.md": "# A\n", "b.md": current });
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "updated a.md\n");
    assert.deepEqual(
      result.written.map((item) => item.path),
      ["a.md"],
    );
    assert.equal(result.written[0]?.text, updateMarkdown("# A\n").markdown);
    assert.deepEqual(result.reads, ["a.md", "b.md"]);
  });

  test("--check reports every stale file and does not write", () => {
    const current = updateMarkdown("# B\n").markdown;
    const stale = capture(["--check", "a.md", "b.md"], { "a.md": "# A\n", "b.md": current });
    assert.equal(stale.code, 1);
    assert.equal(stale.stdout, "");
    assert.equal(stale.stderr, "a.md: table of contents is out of date\n");
    assert.deepEqual(stale.written, []);

    const both = capture(["--check", "a.md", "c.md"], { "a.md": "# A\n", "c.md": "# C\n" });
    assert.equal(both.code, 1);
    assert.equal(
      both.stderr,
      "a.md: table of contents is out of date\nc.md: table of contents is out of date\n",
    );
    assert.deepEqual(both.written, []);

    const clean = capture(["--check", "b.md"], { "b.md": current });
    assert.equal(clean.code, 0);
    assert.equal(clean.stdout, "");
    assert.equal(clean.stderr, "");
    assert.deepEqual(clean.written, []);
  });

  test("--lint reports skipped levels and empty headings without writing", () => {
    const files = {
      "a.md": "# Title\n\n### Jump\n\n#\n",
      "b.md": "## Only\n\n### Next\n",
    };
    const result = capture(["--lint", "a.md", "b.md"], files);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.deepEqual(result.written, []);
    assert.equal(
      result.stderr,
      [
        "a.md:3: skipped heading level: h1 to h3 skips h2",
        "a.md:5: empty heading",
        "",
      ].join("\n"),
    );

    const clean = capture(["--lint", "b.md"], files);
    assert.equal(clean.code, 0);
    assert.equal(clean.stdout, "");
    assert.equal(clean.stderr, "");
    assert.deepEqual(clean.written, []);

    const piped = capture(["--lint", "--stdin"], {}, "# Title\n\n#\n");
    assert.equal(piped.code, 1);
    assert.equal(piped.stdout, "");
    assert.equal(piped.stdinReads, 1);
    assert.equal(piped.stderr, "stdin:3: empty heading\n");

    const directory = tempDir();
    try {
      const path = join(directory, "notes.md");
      const original = "# Title\n\n### Jump\n";
      writeFileSync(path, original);
      const fromDisk = runCli(["--lint", path]);
      assert.equal(fromDisk.status, 1);
      assert.equal(fromDisk.stdout, "");
      assert.equal(fromDisk.stderr, `${path}:3: skipped heading level: h1 to h3 skips h2\n`);
      assert.equal(readFileSync(path, "utf8"), original);

      const ok = runCli(["--lint", "--stdin"], undefined, "## Fine\n\n### Child\n");
      assert.equal(ok.status, 0, ok.stderr);
      assert.equal(ok.stdout, "");
      assert.equal(ok.stderr, "");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--stdout prints the documents and does not write", () => {
    const result = capture(["--stdout", "a.md", "b.md"], { "a.md": "# A\n", "b.md": "# B\n" });
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.deepEqual(result.written, []);
    assert.equal(
      result.stdout,
      updateMarkdown("# A\n").markdown + updateMarkdown("# B\n").markdown,
    );
  });

  test("reads standard input and can print markdown or json", () => {
    const updated = capture(["--stdin"], {}, "# A\n");
    assert.equal(updated.code, 0);
    assert.equal(updated.stdinReads, 1);
    assert.equal(updated.reads.length, 0);
    assert.equal(updated.stdout, updateMarkdown("# A\n").markdown);
    assert.deepEqual(updated.written, []);

    const stale = capture(["--check", "--stdin"], {}, "# A\n");
    assert.equal(stale.code, 1);
    assert.equal(stale.stdout, "");
    assert.equal(stale.stderr, "standard input: table of contents is out of date\n");

    const current = updateMarkdown("# A\n").markdown;
    const clean = capture(["--stdin", "--check"], {}, current);
    assert.equal(clean.code, 0);
    assert.equal(clean.stdout, "");
    assert.equal(clean.stderr, "");

    const json = capture(["--stdin", "--format", "json", "--exclude", "^Skip$"], {}, "# Keep\n\n## Skip\n");
    assert.equal(json.code, 0);
    assert.equal(json.stderr, "");
    assert.equal(json.stdinReads, 1);
    assert.deepEqual(json.written, []);
    const parsed = JSON.parse(json.stdout) as Array<{
      source: string;
      changed: boolean;
      headings: Array<{ level: number; text: string; slug: string; line: number }>;
      markdown: string;
    }>;
    assert.equal(json.stdout, `${JSON.stringify(parsed, null, 2)}\n`);
    assert.equal(parsed.length, 1);
    const record = parsed[0];
    assert.ok(record);
    assert.equal(record.source, "stdin");
    assert.equal(record.changed, true);
    assert.deepEqual(record.headings, [{ level: 1, text: "Keep", slug: "keep", line: 1 }]);
    assert.equal(record.markdown, updateMarkdown("# Keep\n\n## Skip\n", { exclude: ["^Skip$"] }).markdown);

    const checked = capture(["--check", "--format=json", "--stdin"], {}, "# Keep\n");
    assert.equal(checked.code, 1);
    assert.equal(checked.stderr, "");
    assert.equal(JSON.parse(checked.stdout)[0].changed, true);
    assert.deepEqual(checked.written, []);

    const currentJson = capture(["--stdin", "--check", "--format", "json"], {}, current);
    assert.equal(currentJson.code, 0);
    assert.equal(currentJson.stderr, "");
    assert.equal(JSON.parse(currentJson.stdout)[0].changed, false);
    assert.equal(JSON.parse(currentJson.stdout)[0].markdown, current);
  });

  test("--format json reports files and does not edit them", () => {
    const files = { "a.md": "# A\n", "b.md": "# B\n\n## B\n" };
    const result = capture(["--format", "json", "a.md", "b.md"], files);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.deepEqual(result.written, []);
    const parsed = JSON.parse(result.stdout) as Array<{ source: string; markdown: string; headings: unknown[] }>;
    assert.deepEqual(
      parsed.map((record) => record.source),
      ["a.md", "b.md"],
    );
    assert.equal(parsed[0]?.markdown, updateMarkdown("# A\n").markdown);
    assert.equal(parsed[1]?.markdown, updateMarkdown("# B\n\n## B\n").markdown);
    assert.equal((parsed[1]?.headings as Array<{ slug: string }>).at(-1)?.slug, "b-1");

    const blocked = capture(["--format", "json", "a.md", "missing.md"], files);
    assert.equal(blocked.code, 1);
    assert.equal(blocked.stdout, "");
    assert.deepEqual(blocked.written, []);
    assert.match(blocked.stderr, /input file not found: missing.md/);
  });

  test("names unreadable files, binary input, and write failures", () => {
    const missing = capture(["missing.md"], {});
    assert.equal(missing.code, 1);
    assert.equal(missing.stdout, "");
    assert.equal(missing.stderr, "r8-markdown-toc: input file not found: missing.md\n");

    const binary = capture(["story.md"], { "story.md": "# A\0\n" });
    assert.equal(binary.code, 1);
    assert.equal(binary.stdout, "");
    assert.deepEqual(binary.written, []);
    assert.equal(binary.stderr, "r8-markdown-toc: binary input file: story.md\n");

    const binaryStdin = capture(["--stdin"], {}, "a\0");
    assert.equal(binaryStdin.code, 1);
    assert.equal(binaryStdin.stdout, "");
    assert.equal(binaryStdin.stderr, "r8-markdown-toc: binary standard input\n");

    const unclosed = capture(["a.md"], { "a.md": `# T\n\n${DEFAULT_START}\n` });
    assert.equal(unclosed.code, 1);
    assert.deepEqual(unclosed.written, []);
    assert.match(unclosed.stderr, /unclosed table of contents/);

    for (const [code, message] of [
      ["EISDIR", "input file is a directory: story.md"],
      ["EACCES", "unreadable input file: story.md (permission denied)"],
      ["EPERM", "unreadable input file: story.md (permission denied)"],
      ["EIO", "unreadable input file: story.md (input/output error)"],
    ] as const) {
      let stderr = "";
      const status = main(["story.md"], {
        readFile(): string {
          throw Object.assign(new Error(code), { code });
        },
        readStdin(): string {
          return "";
        },
        writeStdout(): void {},
        writeStderr(text: string): void {
          stderr += text;
        },
        writeFile(): void {
          throw new Error("unexpected write");
        },
      });
      assert.equal(status, 1, code);
      assert.equal(stderr, `r8-markdown-toc: ${message}\n`);
    }

    let stderr = "";
    const denied = main(["story.md"], {
      readFile(): string {
        return "# A\n";
      },
      readStdin(): string {
        return "";
      },
      writeStdout(): void {},
      writeStderr(text: string): void {
        stderr += text;
      },
      writeFile(): void {
        throw Object.assign(new Error("EACCES"), { code: "EACCES" });
      },
    });
    assert.equal(denied, 1);
    assert.equal(stderr, "r8-markdown-toc: permission denied writing output file: story.md\n");

    let detail = "";
    const generic = main(["--stdin"], {
      readFile(): string {
        return "";
      },
      readStdin(): string {
        throw new Error("boom");
      },
      writeStdout(): void {},
      writeStderr(text: string): void {
        detail += text;
      },
      writeFile(): void {
        throw new Error("unexpected write");
      },
    });
    assert.equal(generic, 1);
    assert.equal(detail, "r8-markdown-toc: cannot read standard input: boom\n");
  });

  test("stops after a later missing file without printing a partial --stdout result", () => {
    const update = capture(["good.md", "missing.md"], { "good.md": "# A\n" });
    assert.equal(update.code, 1);
    assert.equal(update.stdout, "updated good.md\n");
    assert.equal(update.written.length, 1);
    assert.match(update.stderr, /input file not found: missing.md/);

    const printed = capture(["--stdout", "good.md", "missing.md"], { "good.md": "# A\n" });
    assert.equal(printed.code, 1);
    assert.equal(printed.stdout, "");
    assert.deepEqual(printed.written, []);
    assert.match(printed.stderr, /input file not found: missing.md/);
  });

  test("passes level, bullet, title, and marker options through to the writer", () => {
    const source = "# Guide\n\n## Guide\n";
    const numbered = capture(["--numbered", "--min-depth", "2", "--stdout", "a.md"], {
      "a.md": "# One\n\n## Two\n\n### Three\n",
    });
    assert.equal(numbered.code, 0, numbered.stderr);
    assert.equal(
      numbered.stdout,
      updateMarkdown("# One\n\n## Two\n\n### Three\n", { bullet: "1.", minDepth: 2 }).markdown,
    );
    assert.match(numbered.stdout, /^1\. \[Two\]\(#two\)/m);
    assert.doesNotMatch(numbered.stdout, /\[One\]/);

    const skipped = capture(["--skip-title", "--bullet", "1.", "--stdout", "a.md"], { "a.md": source });
    assert.equal(skipped.code, 0);
    assert.equal(
      skipped.stdout,
      updateMarkdown(source, { skipTitle: true, bullet: "1." }).markdown,
    );

    const ranged = capture(["--min-level=2", "--max-level", "2", "a.md"], {
      "a.md": "# One\n\n## Two\n\n### Three\n",
    });
    assert.equal(ranged.code, 0);
    assert.equal(ranged.written[0]?.text, updateMarkdown("# One\n\n## Two\n\n### Three\n", {
      minLevel: 2,
      maxLevel: 2,
    }).markdown);

    const filtered = "# Keep\n\n## Draft\n\n## Public\n";
    const excluded = capture(["--exclude", "^Draft$", "--exclude", "nope", "--stdout", "a.md"], {
      "a.md": filtered,
    });
    assert.equal(excluded.code, 0, excluded.stderr);
    assert.equal(excluded.stdout, updateMarkdown(filtered, { exclude: ["^Draft$", "nope"] }).markdown);
    assert.match(excluded.stdout, /\[Public\]\(#public\)/);
    assert.doesNotMatch(excluded.stdout, /\[Draft\]/);

    const nested = "# Notes\n\n## Notes\n\n### Notes\n";
    const limited = capture(["--max-depth", "2", "--stdout", "a.md"], { "a.md": nested });
    assert.equal(limited.code, 0, limited.stderr);
    assert.equal(limited.stdout, updateMarkdown(nested, { maxDepth: 2 }).markdown);
    assert.match(limited.stdout, /\[Notes\]\(#notes-1\)/);
    assert.doesNotMatch(limited.stdout, /#notes-2/);

    const marked = capture(["--start", "<!-- toc -->", "--end=<!-- /toc -->", "--stdout", "a.md"], {
      "a.md": "# A\n",
    });
    assert.equal(
      marked.stdout,
      updateMarkdown("# A\n", { startMarker: "<!-- toc -->", endMarker: "<!-- /toc -->" }).markdown,
    );
  });
});

describe("executable and fixtures", () => {
  const names = [
    "guide",
    "setext",
    "setext-multi",
    "front-matter",
    "duplicates",
    "inline",
    "fenced",
    "no-headings",
    "nested",
  ];

  test("the cli file runs and prints help", () => {
    const direct = spawnSync(cliPath, ["--help"], { encoding: "utf8", timeout: 15_000 });
    assert.equal(direct.status, 0, `${direct.stderr ?? ""}${direct.error?.message ?? ""}`);
    assert.match(direct.stdout ?? "", /Usage: r8-markdown-toc/);

    const viaNode = runCli(["--help"]);
    assert.equal(viaNode.status, 0, viaNode.stderr);
    assert.equal(viaNode.stderr, "");
    assert.match(viaNode.stdout, /--check/);
  });

  test("updates each fixture to its expected document", () => {
    for (const name of names) {
      const input = readFileSync(join(fixturesDir, `${name}.md`), "utf8");
      const expected = readFileSync(join(expectedDir, `${name}.md`), "utf8");
      const directory = tempDir();
      try {
        const copy = join(directory, `${name}.md`);
        writeFileSync(copy, input);
        const updated = runCli([copy]);
        assert.equal(updated.status, 0, `${name}: ${updated.stderr}`);
        assert.equal(updated.stderr, "");
        assert.equal(updated.stdout, `updated ${copy}\n`);
        assert.equal(readFileSync(copy, "utf8"), expected, name);

        const again = runCli([copy]);
        assert.equal(again.status, 0, again.stderr);
        assert.equal(again.stdout, "");
        assert.equal(again.stderr, "");
        assert.equal(readFileSync(copy, "utf8"), expected);

        const check = runCli(["--check", copy]);
        assert.equal(check.status, 0, check.stderr);
        assert.equal(check.stdout, "");
        assert.equal(check.stderr, "");
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  });

  test("checks the current fixture, rejects the stale one, and preserves both", () => {
    const currentPath = join(fixturesDir, "current.md");
    const stalePath = join(fixturesDir, "stale.md");
    const current = readFileSync(currentPath, "utf8");
    const stale = readFileSync(stalePath, "utf8");
    const expected = readFileSync(join(expectedDir, "guide.md"), "utf8");
    assert.equal(current, expected);

    const clean = runCli(["--check", currentPath]);
    assert.equal(clean.status, 0, clean.stderr);
    assert.equal(clean.stdout, "");
    assert.equal(clean.stderr, "");

    const dirty = runCli(["--check", currentPath, stalePath]);
    assert.equal(dirty.status, 1);
    assert.equal(dirty.stdout, "");
    assert.equal(dirty.stderr, `${stalePath}: table of contents is out of date\n`);
    assert.equal(readFileSync(currentPath, "utf8"), current);
    assert.equal(readFileSync(stalePath, "utf8"), stale);

    const directory = tempDir();
    try {
      const copy = join(directory, "stale.md");
      writeFileSync(copy, stale);
      const updated = runCli([copy]);
      assert.equal(updated.status, 0, updated.stderr);
      assert.equal(readFileSync(copy, "utf8"), expected);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("does not rewrite a current file or its modification time", () => {
    const directory = tempDir();
    try {
      const copy = join(directory, "current.md");
      writeFileSync(copy, readFileSync(join(fixturesDir, "current.md")));
      const past = new Date("2020-01-01T00:00:00Z");
      utimesSync(copy, past, past);
      const before = statSync(copy).mtimeMs;
      const result = runCli([copy]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, "");
      assert.equal(result.stderr, "");
      assert.equal(statSync(copy).mtimeMs, before);

      const printed = runCli(["--stdout", copy]);
      assert.equal(printed.status, 0, printed.stderr);
      assert.equal(printed.stdout, readFileSync(copy, "utf8"));
      assert.equal(statSync(copy).mtimeMs, before);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("applies fixture options without editing the source", () => {
    const nested = join(fixturesDir, "nested.md");
    const source = readFileSync(nested, "utf8");
    const ranged = runCli(["--min-level", "2", "--max-level", "2", "--stdout", nested]);
    assert.equal(ranged.status, 0, ranged.stderr);
    assert.equal(ranged.stdout, updateMarkdown(source, { minLevel: 2, maxLevel: 2 }).markdown);
    assert.equal(readFileSync(nested, "utf8"), source);

    const guide = join(fixturesDir, "guide.md");
    const depth = runCli(["--max-depth", "2", "--stdout", nested]);
    assert.equal(depth.status, 0, depth.stderr);
    assert.equal(depth.stdout, updateMarkdown(source, { maxDepth: 2 }).markdown);
    assert.match(depth.stdout, /\[Two\]\(#two\)/);
    assert.match(depth.stdout, /\[Two again\]\(#two-again\)/);
    assert.doesNotMatch(depth.stdout, /#three/);
    assert.equal(readFileSync(nested, "utf8"), source);

    const skipped = runCli(["--skip-title", "--bullet", "*", "--stdout", guide]);
    assert.equal(skipped.status, 0, skipped.stderr);
    assert.equal(
      skipped.stdout,
      updateMarkdown(readFileSync(guide, "utf8"), { skipTitle: true, bullet: "*" }).markdown,
    );
  });

  test("resolves fixture paths from the working directory", () => {
    const result = runCli(["--check", "fixtures/current.md"], packageRoot);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "");
  });

  test("fails on a missing path, a directory, an unclosed marker, and a null byte", () => {
    const missing = runCli(["does-not-exist.md"], packageRoot);
    assert.equal(missing.status, 1);
    assert.equal(missing.stdout, "");
    assert.equal(missing.stderr, "r8-markdown-toc: input file not found: does-not-exist.md\n");

    const directory = runCli([fixturesDir]);
    assert.equal(directory.status, 1);
    assert.equal(directory.stdout, "");
    assert.match(directory.stderr, /input file is a directory:/);

    const unclosedPath = join(fixturesDir, "unclosed.md");
    const before = readFileSync(unclosedPath, "utf8");
    const unclosed = runCli([unclosedPath]);
    assert.equal(unclosed.status, 1);
    assert.equal(unclosed.stdout, "");
    assert.match(unclosed.stderr, /unclosed table of contents/);
    assert.equal(readFileSync(unclosedPath, "utf8"), before);

    const folder = tempDir();
    try {
      const binaryPath = join(folder, "notes.md");
      writeFileSync(binaryPath, Buffer.from("hello\0"));
      const binary = runCli([binaryPath]);
      assert.equal(binary.status, 1);
      assert.equal(binary.stdout, "");
      assert.equal(binary.stderr, `r8-markdown-toc: binary input file: ${binaryPath}\n`);
      assert.equal(readFileSync(binaryPath, "utf8"), "hello\0");
      assert.equal(existsSync(binaryPath), true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("reads a filename that starts with a dash after --", () => {
    const directory = tempDir();
    try {
      const path = join(directory, "--check");
      writeFileSync(path, "# Dash\n");
      const result = runCli(["--", path]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, `updated ${path}\n`);
      assert.equal(readFileSync(path, "utf8"), updateMarkdown("# Dash\n").markdown);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("updates standard input from a pipe", () => {
    const piped = runCli(["--stdin"], undefined, "# Piped\n");
    assert.equal(piped.status, 0, piped.stderr);
    assert.equal(piped.stderr, "");
    assert.equal(piped.stdout, updateMarkdown("# Piped\n").markdown);

    const json = runCli(["--format", "json", "--stdin"], undefined, "# Piped\n\n## Piped\n");
    assert.equal(json.status, 0, json.stderr);
    assert.equal(json.stderr, "");
    const parsed = JSON.parse(json.stdout) as Array<{
      source: string;
      headings: Array<{ slug: string }>;
      markdown: string;
    }>;
    assert.equal(parsed[0]?.source, "stdin");
    assert.deepEqual(
      parsed[0]?.headings.map((heading) => heading.slug),
      ["piped", "piped-1"],
    );
    assert.equal(parsed[0]?.markdown, updateMarkdown("# Piped\n\n## Piped\n").markdown);

    const stale = runCli(["--check", "--stdin"], undefined, "# Piped\n");
    assert.equal(stale.status, 1);
    assert.equal(stale.stdout, "");
    assert.equal(stale.stderr, "standard input: table of contents is out of date\n");
  });

  test("the readme table of contents is current", () => {
    const result = runCli(["--check", "README.md"], packageRoot);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "");
  });
});

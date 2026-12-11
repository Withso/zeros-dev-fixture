import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { DEFAULT_MAX_FILES, VERSION, main, parseArgs } from "../src/cli.ts";

function report(rows: ReadonlyArray<readonly [string, number]>): string {
  return rows.map(([word, count]) => `${word}\t${count}\n`).join("");
}

const sampleFiltered = report([
  ["cat", 3],
  ["mat", 3],
  ["sat", 3],
  ["cat's", 1],
  ["chase", 1],
  ["dog", 1],
  ["don't", 1],
  ["it's", 1],
]);

const sampleSensitive = report([
  ["the", 4],
  ["cat", 3],
  ["mat", 3],
  ["sat", 3],
  ["The", 2],
  ["on", 2],
  ["Don't", 1],
  ["It's", 1],
  ["a", 1],
  ["cat's", 1],
  ["chase", 1],
  ["dog", 1],
  ["too", 1],
]);

const sampleSensitiveStopped = report([
  ["cat", 3],
  ["mat", 3],
  ["sat", 3],
  ["The", 2],
  ["Don't", 1],
  ["It's", 1],
  ["cat's", 1],
  ["chase", 1],
  ["dog", 1],
]);

const combined = report([
  ["cat", 4],
  ["mat", 3],
  ["sat", 3],
  ["bird", 2],
  ["and", 1],
  ["cat's", 1],
  ["chase", 1],
  ["dog", 1],
  ["don't", 1],
  ["it's", 1],
  ["sings", 1],
]);

interface Captured {
  code: number;
  stdout: string;
  stderr: string;
  reads: string[];
  stdinReads: number;
  written: string[];
}

function capture(argv: readonly string[], files: Record<string, string>, stdin = ""): Captured {
  let stdout = "";
  let stderr = "";
  const reads: string[] = [];
  let stdinReads = 0;
  const written: string[] = [];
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
    writeFile(filePath: string): void {
      written.push(filePath);
    },
  });
  return { code, stdout, stderr, reads, stdinReads, written };
}

const cliPath = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const samplePath = fileURLToPath(new URL("../samples/sample.txt", import.meta.url));
const extraPath = fileURLToPath(new URL("../samples/extra.txt", import.meta.url));
const stopwordsPath = fileURLToPath(new URL("../samples/stopwords.txt", import.meta.url));
const excludePath = fileURLToPath(new URL("../samples/exclude.txt", import.meta.url));
const samplesDir = fileURLToPath(new URL("../samples/", import.meta.url));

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

describe("argument parsing", () => {
  test("shows help without reading files", () => {
    for (const argv of [
      ["--help"],
      ["-h"],
      ["missing.txt", "--help"],
      ["--top", "--help"],
    ]) {
      const result = capture(argv, {});
      assert.equal(result.code, 0, argv.join(" "));
      assert.equal(result.reads.length, 0);
      assert.equal(result.stderr, "");
      assert.match(result.stdout, /--top <N>/);
      assert.match(result.stdout, /--phrases <N>/);
      assert.match(result.stdout, /--sort <name>/);
      assert.match(result.stdout, /--stdin/);
      assert.match(result.stdout, /--max-files <N>/);
      assert.match(result.stdout, /--summary/);
      assert.match(result.stdout, /--min-length <N>/);
      assert.match(result.stdout, /--ignore-case/);
      assert.match(result.stdout, /--stopwords <file>/);
      assert.match(result.stdout, /--exclude-file <file>/);
      assert.match(result.stdout, /--format <name>/);
      assert.match(result.stdout, /--output <file>/);
      assert.match(result.stdout, /--force/);
      assert.match(result.stdout, /--json/);
      assert.match(result.stdout, /--version/);
      assert.match(result.stdout, /word,count/);
      assert.match(result.stdout, /<word><TAB><count>/);
      assert.match(result.stdout, /counted together/);
      assert.match(result.stdout, /#/);
      assert.match(result.stdout, /UTF-16 code units/);
    }
  });

  test("prints the package version and does not read files", () => {
    const result = capture(["--version", "missing.txt"], {});
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.reads.length, 0);
    assert.equal(result.stdout, `wordfreq ${VERSION}\n`);

    const helped = capture(["--help", "--version"], {});
    assert.equal(helped.code, 0);
    assert.equal(helped.reads.length, 0);
    assert.match(helped.stdout, /Usage: wordfreq/);

    const asFile = parseArgs(["--", "--version"]);
    assert.equal(asFile.version, false);
    assert.deepEqual(asFile.files, ["--version"]);

    const direct = runCli(["--version"]);
    assert.equal(direct.status, 0, direct.stderr);
    assert.equal(direct.stderr, "");
    assert.equal(direct.stdout, `wordfreq ${VERSION}\n`);
  });

  test("reads a pipe and can sort the combined text alphabetically", () => {
    const alpha = capture(["--stdin", "--sort", "alpha"], {}, "b b a B\n");
    assert.equal(alpha.code, 0);
    assert.equal(alpha.stderr, "");
    assert.equal(alpha.reads.length, 0);
    assert.equal(alpha.stdinReads, 1);
    assert.equal(alpha.stdout, "B\t1\na\t1\nb\t2\n");

    const counted = capture(["--stdin", "--sort", "count", "story.txt"], { "story.txt": "a a\n" }, "b b b\n");
    assert.equal(counted.code, 0);
    assert.equal(counted.stdout, "b\t3\na\t2\n");
    assert.deepEqual(counted.reads, ["story.txt"]);

    const limited = capture(["--stdin", "--sort=alpha", "--top", "2"], {}, "c c b a\n");
    assert.equal(limited.stdout, "a\t1\nb\t1\n");

    const empty = capture(["--stdin"], {}, "");
    assert.equal(empty.code, 0);
    assert.equal(empty.stdout, "");

    const missing = capture(["--stdin", "missing.txt"], {}, "cat\n");
    assert.equal(missing.code, 1);
    assert.equal(missing.stdout, "");
    assert.equal(missing.stdinReads, 0);
    assert.equal(missing.stderr, "wordfreq: input file not found: missing.txt\n");

    const piped = runCli(["--stdin", "--sort", "alpha"], undefined, "dog dog cat\n");
    assert.equal(piped.status, 0, piped.stderr);
    assert.equal(piped.stderr, "");
    assert.equal(piped.stdout, "cat\t1\ndog\t2\n");
  });

  test("counts phrases with the same filters", () => {
    const files = {
      "story.txt": "The cat sat on the mat.\n",
      "ex.txt": "on\n",
    };
    const bigrams = capture(
      ["--phrases", "2", "--ignore-case", "--exclude-file", "ex.txt", "--stopwords", "stops.txt", "story.txt"],
      { ...files, "stops.txt": "the\n" },
    );
    assert.equal(bigrams.code, 0);
    assert.equal(bigrams.stderr, "");
    assert.equal(bigrams.stdout, "cat sat\t1\n");

    const sorted = capture(
      ["--phrases=3", "--sort", "alpha", "--json", "story.txt"],
      { "story.txt": "one two three four\n" },
    );
    assert.deepEqual(JSON.parse(sorted.stdout), [
      { word: "one two three", count: 1 },
      { word: "two three four", count: 1 },
    ]);

    const split = capture(["--phrases", "2", "--stdin", "left.txt"], { "left.txt": "black\n" }, "bird\n");
    assert.equal(split.code, 0);
    assert.equal(split.stdout, "");
    assert.equal(split.stdinReads, 1);

    const piped = runCli(
      ["--stdin", "--phrases", "2", "--ignore-case", "--stopwords", stopwordsPath],
      undefined,
      "the cat sat on the mat\n",
    );
    assert.equal(piped.status, 0, piped.stderr);
    assert.equal(piped.stderr, "");
    assert.equal(piped.stdout, "cat sat\t1\n");
  });

  test("requires an input file", () => {
    const result = capture([], {});
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /no input files/);
  });

  test("rejects unknown options and bad values before reading files", () => {
    const cases: Array<readonly [readonly string[], RegExp]> = [
      [["--verbose"], /unknown option: --verbose/],
      [["--ignore-case=yes"], /does not take a value/],
      [["--top"], /missing value for --top/],
      [["--top="], /missing value for --top/],
      [["--stopwords"], /missing value for --stopwords/],
      [["--top", "-1", "story.txt"], /non-negative integer/],
      [["--top", "1.5", "story.txt"], /non-negative integer/],
      [["--top", "01x", "story.txt"], /non-negative integer/],
      [["--json=1"], /--json does not take a value/],
      [["--version=1"], /--version does not take a value/],
      [["--min-length"], /missing value for --min-length/],
      [["--min-length="], /missing value for --min-length/],
      [["--min-length", "-2", "story.txt"], /non-negative integer/],
      [["--min-length", "3.5", "story.txt"], /non-negative integer/],
      [["--top", "--json", "story.txt"], /missing value for --top/],
      [["--min-length", "--ignore-case", "story.txt"], /missing value for --min-length/],
      [["--stopwords", "--top", "story.txt"], /missing value for --stopwords/],
      [
        ["--top", "9007199254740993", "story.txt"],
        /--top expects a non-negative integer, got 9007199254740993/,
      ],
      [
        ["--min-length=9007199254740993", "story.txt"],
        /--min-length expects a non-negative integer, got 9007199254740993/,
      ],
      [["--format"], /missing value for --format/],
      [["--format="], /missing value for --format/],
      [["--format", "--json", "story.txt"], /missing value for --format/],
      [["--format", "tsv", "story.txt"], /--format expects text, json, or csv, got tsv/],
      [["--exclude-file"], /missing value for --exclude-file/],
      [["--exclude-file="], /missing value for --exclude-file/],
      [["--exclude-file", "--format", "story.txt"], /missing value for --exclude-file/],
      [["--stdin=1"], /--stdin does not take a value/],
      [["--sort"], /missing value for --sort/],
      [["--sort="], /missing value for --sort/],
      [["--sort", "--stdin"], /missing value for --sort/],
      [["--sort", "freq", "story.txt"], /--sort expects alpha or count, got freq/],
      [["--phrases"], /missing value for --phrases/],
      [["--phrases="], /missing value for --phrases/],
      [["--phrases", "--stdin"], /missing value for --phrases/],
      [["--output"], /missing value for --output/],
      [["--output="], /missing value for --output/],
      [["--output", "--force", "story.txt"], /missing value for --output/],
      [["--force=yes", "story.txt"], /--force does not take a value/],
      [["--max-files"], /missing value for --max-files/],
      [["--max-files="], /missing value for --max-files/],
      [["--max-files", "--stdin"], /missing value for --max-files/],
      [["--max-files", "-1", "story.txt"], /--max-files expects a non-negative integer, got -1/],
      [["--max-files", "1.5", "story.txt"], /--max-files expects a non-negative integer, got 1.5/],
      [["--summary=yes", "story.txt"], /--summary does not take a value/],
      [["--phrases", "0", "story.txt"], /--phrases expects a positive integer, got 0/],
      [["--phrases", "-1", "story.txt"], /--phrases expects a positive integer, got -1/],
      [["--phrases", "1.5", "story.txt"], /--phrases expects a positive integer, got 1.5/],
      [
        ["--phrases", "9007199254740993", "story.txt"],
        /--phrases expects a positive integer, got 9007199254740993/,
      ],
    ];
    for (const [argv, pattern] of cases) {
      let reads = 0;
      let stderr = "";
      const code = main(argv, {
        readFile(): string {
          reads += 1;
          return "";
        },
        readStdin(): string {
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
      assert.equal(code, 1, argv.join(" "));
      assert.equal(reads, 0, argv.join(" "));
      assert.match(stderr, pattern, argv.join(" "));
    }
  });

  test("accepts flags in either form and keeps the last value", () => {
    const parsed = parseArgs([
      "chapter.txt",
      "--top",
      "1",
      "--top=3",
      "--ignore-case",
      "--json",
      "--format",
      "text",
      "--format=csv",
      "--min-length",
      "2",
      "--min-length=4",
      "--stopwords=stops.txt",
      "--exclude-file",
      "one.txt",
      "--exclude-file=two.txt",
      "--sort",
      "alpha",
      "--sort=count",
      "--stdin",
      "--phrases",
      "3",
      "--phrases=2",
      "--output",
      "first.txt",
      "--output=counts.txt",
      "--force",
      "--max-files",
      "4",
      "--max-files=6",
      "--summary",
    ]);
    assert.equal(parsed.help, false);
    assert.equal(parsed.ignoreCase, true);
    assert.equal(parsed.stdin, true);
    assert.equal(parsed.format, "csv");
    assert.equal(parsed.sort, "count");
    assert.equal(parsed.phrases, 2);
    assert.equal(parsed.force, true);
    assert.equal(parsed.maxFiles, 6);
    assert.equal(parsed.summary, true);
    assert.equal(parseArgs(["story.txt"]).maxFiles, DEFAULT_MAX_FILES);
    assert.equal(parsed.outputPath, "counts.txt");
    assert.equal(parsed.top, 3);
    assert.equal(parsed.minLength, 4);
    assert.equal(parsed.stopwordsPath, "stops.txt");
    assert.deepEqual(parsed.excludeFiles, ["one.txt", "two.txt"]);
    assert.deepEqual(parsed.files, ["chapter.txt"]);
    assert.equal(parseArgs(["--format", "csv", "--json"]).format, "json");
    assert.equal(parseArgs(["--sort=alpha"]).sort, "alpha");
  });

  test("counts words from files without joining across boundaries", () => {
    const result = capture(["a.txt", "--ignore-case", "b.txt"], {
      "a.txt": "Black",
      "b.txt": "bird",
    });
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "bird\t1\nblack\t1\n");
  });

  test("applies stopwords, case folding, and --top", () => {
    const files = {
      "story.txt": "The cat sat. The cat ran.\n",
      "stops.txt": "# comments\n\nThe,\n",
    };
    const filtered = capture(
      ["--stopwords", "stops.txt", "--ignore-case", "--top", "1", "story.txt"],
      files,
    );
    assert.equal(filtered.code, 0);
    assert.equal(filtered.stdout, "cat\t2\n");

    const lastListWins = capture(
      ["--stopwords", "unused.txt", "--stopwords", "stops.txt", "story.txt"],
      { ...files, "unused.txt": "cat\n" },
    );
    assert.equal(lastListWins.code, 0);
    assert.equal(lastListWins.stdout, "cat\t2\nran\t1\nsat\t1\n");
  });

  test("reads a filename that starts with a dash after --", () => {
    const result = capture(["--", "--top"], { "--top": "hello hello" });
    assert.equal(result.code, 0);
    assert.equal(result.stdout, "hello\t2\n");
  });

  test("names the file that failed to read", () => {
    const missing = capture(["missing.txt"], {});
    assert.equal(missing.code, 1);
    assert.equal(missing.stdout, "");
    assert.equal(missing.stderr, "wordfreq: input file not found: missing.txt\n");

    const missingList = capture(["--stopwords", "stops.txt", "also-missing.txt"], {});
    assert.equal(missingList.code, 1);
    assert.equal(missingList.stdout, "");
    assert.equal(missingList.stderr, "wordfreq: stopword file not found: stops.txt\n");

    const noInputs = capture(["--stopwords", "stops.txt"], { "stops.txt": "the\n" });
    assert.equal(noInputs.code, 1);
    assert.equal(noInputs.reads.length, 0);
    assert.match(noInputs.stderr, /no input files/);

    for (const [code, role, flag] of [
      ["EISDIR", "input file", []],
      ["EISDIR", "stopword file", ["--stopwords", "bad.txt"]],
      ["EACCES", "input file", []],
      ["EPERM", "stopword file", ["--stopwords", "bad.txt"]],
    ] as const) {
      const path = role === "input file" ? "story.txt" : "bad.txt";
      const argv = role === "input file" ? ["story.txt"] : [...flag, "story.txt"];
      let stderr = "";
      const status = main(argv, {
        readFile(filePath: string): string {
          if (filePath === path) {
            throw Object.assign(new Error(`${code}: ${filePath}`), { code });
          }
          return "hello";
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
      assert.equal(status, 1, `${code} ${role}`);
      if (code === "EISDIR") {
        assert.equal(stderr, `wordfreq: ${role} is a directory: ${path}\n`);
      } else {
        assert.equal(stderr, `wordfreq: unreadable ${role}: ${path} (permission denied)\n`);
      }
    }

    let stderr = "";
    const status = main(["story.txt"], {
      readFile(): string {
        throw new Error("boom");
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
    assert.equal(status, 1);
    assert.equal(stderr, "wordfreq: cannot read input file story.txt: boom\n");
  });

  test("prints a summary after the table without hiding filtered or omitted rows", () => {
    const summary = "total words: 3\nunique words: 2\nfiles read: 1\n";
    const text = capture(["--summary", "--top", "1", "--stdin"], {}, "cat cat dog\n");
    assert.equal(text.code, 0);
    assert.equal(text.stderr, "");
    assert.equal(text.stdout, `cat\t2\n\n${summary}`);

    const json = capture(["--summary", "--json", "--top", "1", "a.txt", "b.txt"], {
      "a.txt": "cat cat",
      "b.txt": "dog",
    });
    assert.equal(json.stdout, `${JSON.stringify([{ word: "cat", count: 2 }], null, 2)}\n\n${"total words: 3\nunique words: 2\nfiles read: 2\n"}`);
    assert.deepEqual(JSON.parse(json.stdout.slice(0, json.stdout.indexOf("\n\n"))), [
      { word: "cat", count: 2 },
    ]);

    const csv = capture(["--summary", "--format", "csv", "--stdin", "story.txt"], { "story.txt": "ant" }, "bee bee\n");
    assert.equal(
      csv.stdout,
      "word,count\nbee,2\nant,1\n\ntotal words: 3\nunique words: 2\nfiles read: 2\n",
    );

    const phrases = capture(["--summary", "--phrases", "2", "story.txt"], {
      "story.txt": "a b a b\n",
    });
    assert.equal(
      phrases.stdout,
      "a b\t2\nb a\t1\n\ntotal words: 3\nunique words: 2\nfiles read: 1\n",
    );

    const filtered = capture(["--summary", "--stopwords", "stops.txt", "story.txt"], {
      "stops.txt": "the\n",
      "story.txt": "the cat the\n",
    });
    assert.equal(filtered.stdout, "cat\t1\n\ntotal words: 1\nunique words: 1\nfiles read: 1\n");

    const empty = capture(["--summary", "empty.txt"], { "empty.txt": "" });
    assert.equal(empty.stdout, "total words: 0\nunique words: 0\nfiles read: 1\n");

    const piped = runCli(["--stdin", "--summary", "--top", "1"], undefined, "cat cat dog\n");
    assert.equal(piped.status, 0, piped.stderr);
    assert.equal(piped.stdout, `cat\t2\n\n${summary}`);
  });

  test("limits how many files are read and rejects binary input", () => {
    const tooMany = capture(["--max-files", "1", "a.txt", "b.txt"], {
      "a.txt": "cat",
      "b.txt": "dog",
    });
    assert.equal(tooMany.code, 1);
    assert.equal(tooMany.stdout, "");
    assert.equal(tooMany.reads.length, 0);
    assert.equal(
      tooMany.stderr,
      "wordfreq: too many input files: got 2, limit is 1 (raise it with --max-files)\n",
    );

    const names: string[] = [];
    for (let index = 0; index < DEFAULT_MAX_FILES + 1; index += 1) {
      names.push(`f${index}.txt`);
    }
    const overDefault = capture(names, {});
    assert.equal(overDefault.reads.length, 0);
    assert.match(
      overDefault.stderr,
      new RegExp(`too many input files: got ${DEFAULT_MAX_FILES + 1}, limit is ${DEFAULT_MAX_FILES}`),
    );

    const allowed = capture(["--max-files", "1", "a.txt"], { "a.txt": "cat cat" });
    assert.equal(allowed.code, 0);
    assert.equal(allowed.stdout, "cat\t2\n");

    const stdinOnly = capture(["--max-files", "0", "--stdin"], {}, "dog");
    assert.equal(stdinOnly.code, 0);
    assert.equal(stdinOnly.stdout, "dog\t1\n");

    const binary = capture(["story.txt"], { "story.txt": "cat\0dog" });
    assert.equal(binary.code, 1);
    assert.equal(binary.stdout, "");
    assert.equal(binary.stderr, "wordfreq: binary input file: story.txt\n");

    const binaryList = capture(["--stopwords", "stops.txt", "story.txt"], {
      "stops.txt": "the\0",
      "story.txt": "cat",
    });
    assert.equal(binaryList.code, 1);
    assert.equal(binaryList.stdout, "");
    assert.deepEqual(binaryList.reads, ["stops.txt"]);
    assert.equal(binaryList.stderr, "wordfreq: binary stopword file: stops.txt\n");

    const binaryStdin = capture(["--stdin"], {}, "cat\0");
    assert.equal(binaryStdin.code, 1);
    assert.equal(binaryStdin.stdout, "");
    assert.equal(binaryStdin.stdinReads, 1);
    assert.equal(binaryStdin.stderr, "wordfreq: binary standard input\n");

    let stderr = "";
    const ioError = main(["--stdin"], {
      readFile(): string {
        return "";
      },
      readStdin(): string {
        throw Object.assign(new Error("EIO"), { code: "EIO" });
      },
      writeStdout(): void {},
      writeStderr(text: string): void {
        stderr += text;
      },
      writeFile(): void {
        throw new Error("unexpected write");
      },
    });
    assert.equal(ioError, 1);
    assert.equal(stderr, "wordfreq: unreadable standard input (input/output error)\n");

    const directory = mkdtempSync(join(tmpdir(), "wordfreq-binary-"));
    try {
      const binaryPath = join(directory, "data.bin");
      writeFileSync(binaryPath, Buffer.from("cat\0dog"));
      const fromDisk = runCli([binaryPath]);
      assert.equal(fromDisk.status, 1);
      assert.equal(fromDisk.stdout, "");
      assert.equal(fromDisk.stderr, `wordfreq: binary input file: ${binaryPath}\n`);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("writes text, json, and csv to a file and refuses to replace it", () => {
    const directory = mkdtempSync(join(tmpdir(), "wordfreq-"));
    try {
      const output = join(directory, "counts.txt");
      const printed = runCli(["--top", "1", samplePath]);
      const created = runCli(["--top", "1", "--output", output, samplePath]);
      assert.equal(created.status, 0, created.stderr);
      assert.equal(created.stdout, "");
      assert.equal(created.stderr, "");
      assert.equal(readFileSync(output, "utf8"), printed.stdout);

      const refused = runCli(["--output", output, "--format", "csv", samplePath]);
      assert.equal(refused.status, 1);
      assert.equal(refused.stdout, "");
      assert.equal(
        refused.stderr,
        `wordfreq: output file exists: ${output} (pass --force to replace it)\n`,
      );
      assert.equal(readFileSync(output, "utf8"), printed.stdout);

      const csv = runCli(["--format", "csv", "--top", "1", samplePath]);
      const replaced = runCli(["--force", "--format", "csv", "--top", "1", `--output=${output}`, samplePath]);
      assert.equal(replaced.status, 0, replaced.stderr);
      assert.equal(replaced.stdout, "");
      assert.equal(readFileSync(output, "utf8"), csv.stdout);

      const jsonOutput = join(directory, "counts.json");
      const json = runCli(["--json", "--top", "1", "--output", jsonOutput, samplePath]);
      assert.equal(json.status, 0, json.stderr);
      assert.equal(json.stdout, "");
      assert.equal(readFileSync(jsonOutput, "utf8"), runCli(["--json", "--top", "1", samplePath]).stdout);

      const source = join(directory, "in.txt");
      writeFileSync(source, "cat cat dog\n");
      const clobber = runCli(["--output", source, source]);
      assert.equal(clobber.status, 1);
      assert.equal(readFileSync(source, "utf8"), "cat cat dog\n");
      const forced = runCli(["--force", "--output", source, source]);
      assert.equal(forced.status, 0, forced.stderr);
      assert.equal(readFileSync(source, "utf8"), "cat\t2\ndog\t1\n");

      const missingParent = join(directory, "missing", "counts.txt");
      const uncreated = runCli(["--output", missingParent, samplePath]);
      assert.equal(uncreated.status, 1);
      assert.equal(uncreated.stdout, "");
      assert.equal(uncreated.stderr, `wordfreq: cannot create output file: ${missingParent}\n`);
      assert.equal(existsSync(missingParent), false);

      const blocked = runCli(["--output", output, "does-not-exist.txt"]);
      assert.equal(blocked.status, 1);
      assert.match(blocked.stderr, /input file not found/);
      assert.equal(readFileSync(output, "utf8"), csv.stdout);

      const asDirectory = runCli(["--force", "--output", samplesDir, samplePath]);
      assert.equal(asDirectory.status, 1);
      assert.equal(asDirectory.stdout, "");
      assert.match(asDirectory.stderr, /output file is a directory:/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }

    const version = capture(["--version", "--output", "counts.txt"], {});
    assert.equal(version.code, 0);
    assert.equal(version.stdout, `wordfreq ${VERSION}\n`);
    assert.deepEqual(version.written, []);

    let stderr = "";
    let stdout = "";
    const denied = main(["--output", "counts.txt", "story.txt"], {
      readFile(): string {
        return "cat cat\n";
      },
      readStdin(): string {
        return "";
      },
      writeStdout(text: string): void {
        stdout += text;
      },
      writeStderr(text: string): void {
        stderr += text;
      },
      writeFile(): void {
        throw Object.assign(new Error("EACCES"), { code: "EACCES" });
      },
    });
    assert.equal(denied, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, "wordfreq: permission denied writing output file: counts.txt\n");
  });

  test("merges curly apostrophes from the input and the stopword file", () => {
    const files = {
      "story.txt": "Don’t don't cat\n",
      "stops.txt": "don’t\n",
    };
    const merged = capture(["story.txt"], files);
    assert.equal(merged.code, 0);
    assert.equal(merged.stdout, "Don't\t1\ncat\t1\ndon't\t1\n");

    const ignored = capture(["--ignore-case", "--stopwords", "stops.txt", "story.txt"], files);
    assert.equal(ignored.code, 0);
    assert.equal(ignored.stdout, "cat\t1\n");

    const json = capture(["--json", "story.txt"], files);
    assert.deepEqual(JSON.parse(json.stdout), [
      { word: "Don't", count: 1 },
      { word: "cat", count: 1 },
      { word: "don't", count: 1 },
    ]);
  });

  test("prints CSV and combines stopwords with exclude files", () => {
    const files = {
      "story.txt": "Don’t cat cat dog bird\n",
      "stops.txt": "bird\n",
      "drop.txt": "dog # not a bird\n",
      "also.txt": "Don’t\n",
    };
    const csv = capture(
      ["--format", "csv", "--stopwords", "stops.txt", "--exclude-file", "drop.txt", "story.txt"],
      files,
    );
    assert.equal(csv.code, 0);
    assert.equal(csv.stderr, "");
    assert.equal(csv.stdout, "word,count\ncat,2\nDon't,1\n");

    const combined = capture(
      [
        "--format=csv",
        "--exclude-file",
        "drop.txt",
        "--exclude-file",
        "also.txt",
        "--top",
        "0",
        "story.txt",
      ],
      files,
    );
    assert.equal(combined.stdout, "word,count\n");

    const excluded = capture(
      ["--exclude-file", "drop.txt", "--exclude-file=also.txt", "--ignore-case", "story.txt"],
      files,
    );
    assert.equal(excluded.stdout, "cat\t2\nbird\t1\n");

    const missing = capture(["--exclude-file", "missing.txt", "story.txt"], files);
    assert.equal(missing.code, 1);
    assert.equal(missing.stdout, "");
    assert.equal(missing.stderr, "wordfreq: exclude file not found: missing.txt\n");
    assert.deepEqual(missing.reads, ["missing.txt"]);
  });

  test("prints JSON and skips words shorter than --min-length", () => {
    const result = capture(["--json", "--min-length", "4", "--top", "1", "story.txt"], {
      "story.txt": "a cat cats cats don't\n",
    });
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    assert.deepEqual(JSON.parse(result.stdout), [{ word: "cats", count: 2 }]);
    assert.equal(result.stdout, `${JSON.stringify(JSON.parse(result.stdout), null, 2)}\n`);

    const empty = capture(["--json", "--min-length", "8", "story.txt"], { "story.txt": "cat" });
    assert.equal(empty.code, 0);
    assert.equal(empty.stdout, "[]\n");
    assert.equal(empty.stderr, "");
  });

  test("--top 0 prints no rows", () => {
    const result = capture(["--top", "0", "story.txt"], { "story.txt": "one two" });
    assert.equal(result.code, 0);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "");
  });
});

describe("executable", () => {
  test("the cli file runs and prints help", () => {
    const direct = spawnSync(cliPath, ["--help"], { encoding: "utf8", timeout: 15_000 });
    assert.equal(direct.status, 0, `${direct.stderr ?? ""}${direct.error?.message ?? ""}`);
    assert.match(direct.stdout ?? "", /Usage: wordfreq/);

    const viaNode = runCli(["--help"]);
    assert.equal(viaNode.status, 0, viaNode.stderr);
    assert.match(viaNode.stdout, /--ignore-case/);
    assert.equal(viaNode.stderr, "");
  });

  test("counts the sample file", () => {
    const result = runCli([samplePath]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, sampleSensitive);
  });

  test("folds case, drops stopwords, and limits with --top", () => {
    const full = runCli(["--ignore-case", "--stopwords", stopwordsPath, samplePath]);
    assert.equal(full.status, 0, full.stderr);
    assert.equal(full.stdout, sampleFiltered);

    const stopped = runCli(["--stopwords", stopwordsPath, samplePath]);
    assert.equal(stopped.status, 0, stopped.stderr);
    assert.equal(stopped.stdout, sampleSensitiveStopped);

    const top = runCli([
      "--top",
      "4",
      "--ignore-case",
      "--stopwords",
      stopwordsPath,
      samplePath,
    ]);
    assert.equal(top.status, 0, top.stderr);
    assert.equal(
      top.stdout,
      report([
        ["cat", 3],
        ["mat", 3],
        ["sat", 3],
        ["cat's", 1],
      ]),
    );
  });

  test("combines sample files in either order", () => {
    const forward = runCli([
      "--ignore-case",
      "--stopwords",
      stopwordsPath,
      samplePath,
      extraPath,
    ]);
    const backward = runCli([
      extraPath,
      samplePath,
      "--stopwords",
      stopwordsPath,
      "--ignore-case",
    ]);
    assert.equal(forward.status, 0, forward.stderr);
    assert.equal(backward.status, 0, backward.stderr);
    assert.equal(forward.stdout, combined);
    assert.equal(backward.stdout, combined);
  });

  test("filters the sample by length and can print JSON", () => {
    const text = runCli([
      "--ignore-case",
      "--stopwords",
      stopwordsPath,
      "--min-length",
      "4",
      samplePath,
    ]);
    assert.equal(text.status, 0, text.stderr);
    assert.equal(
      text.stdout,
      report([
        ["cat's", 1],
        ["chase", 1],
        ["don't", 1],
        ["it's", 1],
      ]),
    );

    const json = runCli([
      "--json",
      "--ignore-case",
      "--min-length=5",
      "--top=2",
      `--stopwords=${stopwordsPath}`,
      samplePath,
    ]);
    assert.equal(json.status, 0, json.stderr);
    assert.equal(json.stderr, "");
    assert.deepEqual(JSON.parse(json.stdout), [
      { word: "cat's", count: 1 },
      { word: "chase", count: 1 },
    ]);
    assert.equal(json.stdout, `${JSON.stringify(JSON.parse(json.stdout), null, 2)}\n`);
  });

  test("prints sample CSV and drops words from an exclude file", () => {
    const result = runCli([
      "--ignore-case",
      "--stopwords",
      stopwordsPath,
      "--exclude-file",
      excludePath,
      "--format",
      "csv",
      "--top",
      "2",
      samplePath,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "word,count\nmat,3\nsat,3\n");

    const directory = runCli(["--exclude-file", samplesDir, samplePath]);
    assert.equal(directory.status, 1);
    assert.equal(directory.stdout, "");
    assert.match(directory.stderr, /exclude file is a directory:/);
  });

  test("resolves paths from the working directory", () => {
    const result = runCli(
      ["--ignore-case", "--stopwords=samples/stopwords.txt", "--top=2", "samples/sample.txt"],
      packageRoot,
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "cat\t3\nmat\t3\n");
  });

  test("fails on a missing path, a directory, and succeeds on an empty file", () => {
    const missing = runCli(["does-not-exist.txt"], packageRoot);
    assert.equal(missing.status, 1);
    assert.equal(missing.stdout, "");
    assert.equal(missing.stderr, "wordfreq: input file not found: does-not-exist.txt\n");

    const directory = runCli([samplesDir]);
    assert.equal(directory.status, 1);
    assert.equal(directory.stdout, "");
    assert.match(directory.stderr, /input file is a directory:/);

    const stopwordDirectory = runCli(["--stopwords", samplesDir, samplePath]);
    assert.equal(stopwordDirectory.status, 1);
    assert.equal(stopwordDirectory.stdout, "");
    assert.match(stopwordDirectory.stderr, /stopword file is a directory:/);

    const empty = runCli(["/dev/null"]);
    assert.equal(empty.status, 0, empty.stderr);
    assert.equal(empty.stdout, "");
  });
});

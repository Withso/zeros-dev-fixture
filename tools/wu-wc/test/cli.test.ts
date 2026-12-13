import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { VERSION, main } from "../src/cli.ts";

interface Captured {
  code: number;
  stdout: string;
  stderr: string;
  reads: string[];
  stdinReads: number;
}

function capture(
  argv: readonly string[],
  files: Record<string, string>,
  stdin = "",
  failures: Record<string, string> = {},
): Captured {
  let stdout = "";
  let stderr = "";
  const reads: string[] = [];
  let stdinReads = 0;
  const code = main(argv, {
    readFile(filePath: string): string {
      reads.push(filePath);
      const failure = failures[filePath];
      if (failure !== undefined) {
        const error = new Error(`${failure}: ${filePath}`);
        Object.assign(error, { code: failure });
        throw error;
      }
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
  });
  return { code, stdout, stderr, reads, stdinReads };
}

const cliPath = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const packageRoot = fileURLToPath(new URL("..", import.meta.url));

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

describe("command line", () => {
  test("shows help and the package version without reading input", () => {
    for (const argv of [["--help"], ["-h"], ["missing.txt", "--help"], ["-lwmh"], ["--stdin", "-h"]]) {
      const result = capture(argv, {}, "secret");
      assert.equal(result.code, 0, argv.join(" "));
      assert.equal(result.stderr, "", argv.join(" "));
      assert.equal(result.reads.length, 0, argv.join(" "));
      assert.equal(result.stdinReads, 0, argv.join(" "));
      assert.match(result.stdout, /Usage: wu-wc/);
      assert.match(result.stdout, /-l, --lines/);
      assert.match(result.stdout, /-w, --words/);
      assert.match(result.stdout, /-m, --chars/);
      assert.match(result.stdout, /--json/);
      assert.match(result.stdout, /--stdin/);
      assert.match(result.stdout, /--version/);
      assert.match(result.stdout, /Unicode code points/);
      assert.match(result.stdout, /don't/);
      assert.match(result.stdout, /"total"/);
    }

    const version = capture(["--version", "missing.txt", "--stdin"], {}, "secret");
    assert.equal(version.code, 0);
    assert.equal(version.stderr, "");
    assert.equal(version.reads.length, 0);
    assert.equal(version.stdinReads, 0);
    assert.equal(version.stdout, `wu-wc ${VERSION}\n`);

    const helpWins = capture(["--version", "--help"], {});
    assert.equal(helpWins.code, 0);
    assert.match(helpWins.stdout, /Usage: wu-wc/);

    const versionWins = capture(["--bogus", "--version"], {});
    assert.equal(versionWins.code, 0);
    assert.equal(versionWins.stdout, `wu-wc ${VERSION}\n`);

    const afterEnd = capture(["--", "--version"], {});
    assert.equal(afterEnd.code, 1);
    assert.equal(afterEnd.stdout, "");
    assert.equal(afterEnd.stderr, "wu-wc: input file not found: --version\n");

    const direct = runCli(["--version"]);
    assert.equal(direct.status, 0, direct.stderr);
    assert.equal(direct.stderr, "");
    assert.equal(direct.stdout, `wu-wc ${VERSION}\n`);
  });

  test("counts a file and standard input", () => {
    const file = capture(["notes.txt"], { "notes.txt": "one two\nthree\n" });
    assert.equal(file.code, 0);
    assert.equal(file.stderr, "");
    assert.deepEqual(file.reads, ["notes.txt"]);
    assert.equal(file.stdinReads, 0);
    assert.equal(file.stdout, "2\t3\t14\tnotes.txt\n");

    const empty = capture(["empty.txt"], { "empty.txt": "" });
    assert.equal(empty.stdout, "0\t0\t0\tempty.txt\n");

    const stdin = capture(["--stdin"], {}, "hi\n");
    assert.equal(stdin.code, 0);
    assert.equal(stdin.reads.length, 0);
    assert.equal(stdin.stdinReads, 1);
    assert.equal(stdin.stdout, "1\t1\t3\t-\n");

    const dash = capture(["-"], {}, "hi\n");
    assert.equal(dash.stdout, "1\t1\t3\t-\n");
    assert.equal(dash.stdinReads, 1);

    const namedDash = capture(["--", "-"], { "-": "x\n" });
    assert.deepEqual(namedDash.reads, ["-"]);
    assert.equal(namedDash.stdinReads, 0);
    assert.equal(namedDash.stdout, "1\t1\t2\t-\n");

    const samples = runCli(["samples/note.txt", "samples/extra.txt"], packageRoot);
    assert.equal(samples.status, 0, samples.stderr);
    assert.equal(samples.stderr, "");
    assert.equal(
      samples.stdout,
      "2\t3\t14\tsamples/note.txt\n0\t2\t3\tsamples/extra.txt\n2\t5\t17\ttotal\n",
    );

    const piped = runCli(["--stdin"], packageRoot, "ab c\n");
    assert.equal(piped.status, 0, piped.stderr);
    assert.equal(piped.stderr, "");
    assert.equal(piped.stdout, "1\t2\t5\t-\n");
  });

  test("totals several inputs and honors count flags", () => {
    const files = {
      "a.txt": "aa\n",
      "b.txt": "b c",
    };

    const both = capture(["a.txt", "b.txt"], files);
    assert.equal(both.code, 0);
    assert.equal(both.stderr, "");
    assert.deepEqual(both.reads, ["a.txt", "b.txt"]);
    assert.equal(both.stdout, "1\t1\t3\ta.txt\n0\t2\t3\tb.txt\n1\t3\t6\ttotal\n");

    const mixed = capture(["a.txt", "--stdin"], files, "b c");
    assert.equal(mixed.stdinReads, 1);
    assert.equal(mixed.stdout, "1\t1\t3\ta.txt\n0\t2\t3\t-\n1\t3\t6\ttotal\n");

    const linesOnly = capture(["-l", "a.txt", "b.txt"], files);
    assert.equal(linesOnly.stdout, "1\ta.txt\n0\tb.txt\n1\ttotal\n");

    const wordsThenLines = capture(["-w", "-l", "a.txt"], files);
    assert.equal(wordsThenLines.stdout, "1\t1\ta.txt\n");

    const charsOnly = capture(["-m", "a.txt"], files);
    assert.equal(charsOnly.stdout, "3\ta.txt\n");

    const allShort = capture(["-lwm", "a.txt"], files);
    assert.equal(allShort.stdout, "1\t1\t3\ta.txt\n");

    const json = capture(["--json", "a.txt", "b.txt"], files);
    assert.equal(json.code, 0);
    assert.equal(
      json.stdout,
      `${JSON.stringify(
        [
          { file: "a.txt", lines: 1, words: 1, chars: 3, bytes: 3 },
          { file: "b.txt", lines: 0, words: 2, chars: 3, bytes: 3 },
          { file: "total", lines: 1, words: 3, chars: 6, bytes: 6 },
        ],
        null,
        2,
      )}\n`,
    );

    const jsonOne = capture(["--json", "a.txt"], files);
    const jsonFlagged = capture(["-w", "--json", "a.txt"], files);
    assert.equal(jsonFlagged.stdout, jsonOne.stdout);
    assert.equal(
      jsonOne.stdout,
      `${JSON.stringify([{ file: "a.txt", lines: 1, words: 1, chars: 3, bytes: 3 }], null, 2)}\n`,
    );
  });

  test("reports usage errors and unreadable files", () => {
    const none = capture([], {});
    assert.equal(none.code, 1);
    assert.equal(none.stdout, "");
    assert.equal(
      none.stderr,
      'wu-wc: no input files\nPass a file, "-", or --stdin. Try "wu-wc --help" for usage.\n',
    );

    const missing = capture(["nope.txt"], {});
    assert.equal(missing.code, 1);
    assert.equal(missing.stdout, "");
    assert.equal(missing.stderr, "wu-wc: input file not found: nope.txt\n");

    const partial = capture(["a.txt", "missing.txt"], { "a.txt": "aa\n" });
    assert.equal(partial.code, 1);
    assert.equal(partial.stdout, "");
    assert.deepEqual(partial.reads, ["a.txt", "missing.txt"]);
    assert.equal(partial.stderr, "wu-wc: input file not found: missing.txt\n");

    const unknown = capture(["--nope", "a.txt"], { "a.txt": "aa\n" });
    assert.equal(unknown.code, 1);
    assert.equal(unknown.stdout, "");
    assert.equal(unknown.reads.length, 0);
    assert.equal(unknown.stderr, "wu-wc: unknown option: --nope\n");

    const shortUnknown = capture(["-x"], {});
    assert.equal(shortUnknown.code, 1);
    assert.equal(shortUnknown.stderr, "wu-wc: unknown option: -x\n");

    const assigned = capture(["--lines=2"], {});
    assert.equal(assigned.code, 1);
    assert.equal(assigned.stdout, "");
    assert.equal(assigned.stderr, "wu-wc: --lines does not take a value\n");

    const badHelp = capture(["--help=1"], {});
    assert.equal(badHelp.code, 1);
    assert.equal(badHelp.stdout, "");
    assert.equal(badHelp.stderr, "wu-wc: --help does not take a value\n");

    const twice = capture(["--stdin", "-"], {}, "a\n");
    assert.equal(twice.code, 1);
    assert.equal(twice.stdout, "");
    assert.equal(twice.stdinReads, 0);
    assert.equal(twice.stderr, "wu-wc: standard input given more than once\n");

    const dashes = capture(["-", "-"], {}, "a\n");
    assert.equal(dashes.code, 1);
    assert.equal(dashes.stdinReads, 0);
    assert.equal(dashes.stderr, "wu-wc: standard input given more than once\n");

    const denied = capture(["secret.txt"], {}, "", { "secret.txt": "EACCES" });
    assert.equal(denied.code, 1);
    assert.equal(denied.stdout, "");
    assert.equal(denied.stderr, "wu-wc: unreadable input file: secret.txt (permission denied)\n");

    const busy = capture(["busy.txt"], {}, "", { "busy.txt": "EBUSY" });
    assert.equal(busy.code, 1);
    assert.equal(busy.stderr, "wu-wc: cannot read input file busy.txt: EBUSY: busy.txt\n");

    const dir = mkdtempSync(join(tmpdir(), "wu-wc-"));
    try {
      const asDir = runCli([dir]);
      assert.equal(asDir.status, 1);
      assert.equal(asDir.stdout, "");
      assert.equal(asDir.stderr, `wu-wc: input file is a directory: ${dir}\n`);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("prints UTF-8 bytes with -c and --bytes", () => {
    const files = {
      "a.txt": "caf\u00e9\n",
      "b.txt": "\u{1F600}",
    };

    const plain = capture(["a.txt"], files);
    assert.equal(plain.stdout, "1\t1\t5\ta.txt\n");

    const long = capture(["--bytes", "a.txt"], files);
    assert.equal(long.code, 0);
    assert.equal(long.stderr, "");
    assert.equal(long.stdout, "6\ta.txt\n");

    const short = capture(["-c", "a.txt"], files);
    assert.equal(short.stdout, "6\ta.txt\n");

    const charsThenBytes = capture(["-c", "-m", "a.txt"], files);
    assert.equal(charsThenBytes.stdout, "5\t6\ta.txt\n");

    const linesAndBytes = capture(["-cl", "a.txt"], files);
    assert.equal(linesAndBytes.stdout, "1\t6\ta.txt\n");

    const both = capture(["-c", "a.txt", "b.txt"], files);
    assert.equal(both.stdout, "6\ta.txt\n4\tb.txt\n10\ttotal\n");
  });

  test("includes bytes in JSON and rejects a value for --bytes", () => {
    const help = capture(["--help"], {});
    assert.match(help.stdout, /-c, --bytes/);
    assert.match(help.stdout, /four bytes/);

    const assigned = capture(["--bytes=4"], {});
    assert.equal(assigned.code, 1);
    assert.equal(assigned.stdout, "");
    assert.equal(assigned.stderr, "wu-wc: --bytes does not take a value\n");

    const files = { "a.txt": "caf\u00e9\n" };
    const json = capture(["--json", "a.txt"], files);
    const flagged = capture(["--bytes", "--json", "a.txt"], files);
    assert.equal(flagged.code, 0);
    assert.equal(flagged.stdout, json.stdout);
    assert.equal(
      json.stdout,
      `${JSON.stringify([{ file: "a.txt", lines: 1, words: 1, chars: 5, bytes: 6 }], null, 2)}\n`,
    );
  });

  test("omits the total row with --no-total", () => {
    const files = {
      "a.txt": "aa\n",
      "b.txt": "b c",
    };

    const text = capture(["--no-total", "a.txt", "b.txt"], files);
    assert.equal(text.code, 0);
    assert.equal(text.stderr, "");
    assert.equal(text.stdout, "1\t1\t3\ta.txt\n0\t2\t3\tb.txt\n");

    const withLines = capture(["-l", "--no-total", "a.txt", "b.txt"], files);
    assert.equal(withLines.stdout, "1\ta.txt\n0\tb.txt\n");

    const one = capture(["--no-total", "a.txt"], files);
    assert.equal(one.stdout, "1\t1\t3\ta.txt\n");

    const mixed = capture(["a.txt", "--stdin", "--no-total"], files, "b c");
    assert.equal(mixed.stdinReads, 1);
    assert.equal(mixed.stdout, "1\t1\t3\ta.txt\n0\t2\t3\t-\n");
  });

  test("omits the total object from JSON", () => {
    const files = {
      "a.txt": "aa\n",
      "b.txt": "b c",
    };
    const json = capture(["--json", "--no-total", "a.txt", "b.txt"], files);
    assert.equal(json.code, 0);
    assert.equal(json.stderr, "");
    assert.equal(
      json.stdout,
      `${JSON.stringify(
        [
          { file: "a.txt", lines: 1, words: 1, chars: 3, bytes: 3 },
          { file: "b.txt", lines: 0, words: 2, chars: 3, bytes: 3 },
        ],
        null,
        2,
      )}\n`,
    );
  });

  test("documents --no-total and rejects a value", () => {
    const help = capture(["--help"], {});
    assert.equal(help.code, 0);
    assert.match(help.stdout, /--no-total\s+Omit the total row/);

    const assigned = capture(["--no-total=yes"], {});
    assert.equal(assigned.code, 1);
    assert.equal(assigned.stdout, "");
    assert.equal(assigned.stderr, "wu-wc: --no-total does not take a value\n");

    const asFile = capture(["--", "--no-total"], { "--no-total": "ab\n" });
    assert.equal(asFile.code, 0);
    assert.equal(asFile.stdout, "1\t1\t3\t--no-total\n");
  });
});

#!/usr/bin/env node

import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_END,
  DEFAULT_START,
  TocError,
  compileExclude,
  isBullet,
  formatTocJson,
  lintMarkdown,
  updateMarkdown,
  type Bullet,
  type TocJsonRecord,
  type TocOptions,
} from "./toc.ts";

function readPackageVersion(): string {
  const packagePath = fileURLToPath(new URL("../package.json", import.meta.url));
  const parsed: unknown = JSON.parse(readFileSync(packagePath, "utf8"));
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("version" in parsed) ||
    typeof parsed.version !== "string" ||
    parsed.version.length === 0
  ) {
    throw new Error("package.json is missing a version");
  }
  return parsed.version;
}

export const VERSION = readPackageVersion();

export const HELP_TEXT = `Usage: r8-markdown-toc [options] [file...]

Insert or update a table of contents in Markdown files.
Pass files or --stdin.

Options:
  --check                Do not write. Exit 1 if a table of contents would change
  --lint                 Report skipped heading levels and empty headings. Do not write
  --stdout               Print updated Markdown instead of editing files
  --format <name>        Result format: markdown (default) or json
  --min-level <N>        Smallest heading level to include, from 1 to 6 (default: 1)
  --max-level <N>        Largest heading level to include, from 1 to 6 (default: 6)
  --min-depth <N>        Shallowest nested level to include, from 1 to 6 (default: 1)
  --max-depth <N>        Deepest nested level to include, from 1 to 6 (default: 6)
  --exclude <pattern>    Omit headings whose text matches this regular expression
  --bullet <marker>      List marker: -, *, +, or 1. (default: -)
  --numbered             Number the list (same as --bullet 1.)
  --skip-title           Omit the first heading when it is a level-1 title
  --start <text>         Opening marker line (default: ${DEFAULT_START})
  --end <text>           Closing marker line (default: ${DEFAULT_END})
  --stdin                Read Markdown from standard input and write the result to standard output
  --version              Print the version and exit
  -h, --help             Show this help

The table of contents is the list between the opening and closing markers.
When those markers are already in the file, everything between them is
replaced. When they are absent, they are inserted after the first heading.
A file with no headings gets the markers after YAML front matter, or at
the top. Front matter is a leading --- line paired with a later --- line.

--check compares each file with the Markdown that would be written. It
prints nothing and exits 0 when every file is current. Otherwise it prints
"<file>: table of contents is out of date" for each stale file and exits 1.
It never writes. --check cannot be combined with --stdout.

--lint reports heading problems and does not write. Each line is
"<file>:<line>: <message>". A heading is empty when its visible text is
empty. A heading skips a level when it is more than one level deeper than
the previous heading. The first heading does not skip. For standard input
the file label is "stdin". --lint exits 1 when it reports a problem. It
cannot be combined with --check, --stdout, or --format json.

Without --stdout or --check, a file is written only when its contents would
change. Each written path is reported as "updated <file>". The original
final newline is preserved. An empty file is given one.

Headings are ATX (# through ######) and setext (a paragraph followed by a
line of === or ---). A setext paragraph may span several lines; those lines
are joined with spaces. A blank line ends the paragraph, so it is not part
of the heading. Headings inside fenced code, indented code, block quotes,
lists, HTML comments, and an existing table of contents are ignored.
A comment that begins a line hides the following lines until it closes.
A comment that starts after other text hides only the rest of that line.

Link text is the heading with inline Markdown removed. The fragment is a
GitHub-style slug: lowercase, punctuation removed, spaces turned into
hyphens. Repeated slugs end in -1, -2, and so on. Slugs count every heading,
including headings left out by --skip-title, --min-depth, --max-depth,
--exclude, or the level range. An empty heading is labeled "(empty)".

--exclude drops a heading when its visible text matches the regular
expression. The pattern is not anchored, so "Draft" also matches "Draft
notes". Use ^ and $ to match the whole heading. Repeat --exclude to combine
patterns. A heading is omitted when any pattern matches. Matching is
case-sensitive.

--stdin reads one Markdown document from standard input and writes the
result to standard output. It cannot be combined with file arguments.
--format markdown, the default, writes the updated document. --format json
writes a JSON array of {"source","changed","headings","markdown"} objects
and does not edit files. Each heading is {"level","text","slug","line"}.
With --stdin the source is "stdin". --check with --format json still exits
1 when a document would change, and the JSON is the only output.

The list is nested. A heading one level deeper than its parent is indented
under that parent. Unordered markers take two spaces. --numbered, or
--bullet 1., numbers the list. An ordered child is indented by the width
of each ancestor marker, so the child of "10." stays inside that item.
When both --numbered and --bullet are set, the last one wins.
Depth is counted from the shallowest heading that remains after
--min-level, --max-level, --skip-title, and --exclude. 1 is that top list
level. --min-depth drops shallower entries and the list is indented again
from what remains. --max-depth drops deeper entries. The defaults, 1 and 6,
keep every nested level. --min-depth cannot be greater than --max-depth.
--min-level cannot be greater than --max-level. The last value wins when
an option is repeated, except --exclude, which adds a pattern. --check,
--stdout, --skip-title, --numbered, --lint, and --stdin do not take values.

Paths are relative to the current working directory. A file or standard
input that contains a null byte is binary and is left unchanged. Pass --
before a path that starts with a dash.

Examples:
  r8-markdown-toc README.md
  r8-markdown-toc --check docs/guide.md docs/api.md
  r8-markdown-toc --lint chapter.md
  r8-markdown-toc --min-level 2 --skip-title README.md
  r8-markdown-toc --min-depth 2 --max-depth 3 chapter.md
  r8-markdown-toc --numbered chapter.md
  r8-markdown-toc --exclude '^Draft' --exclude 'Internal' chapter.md
  r8-markdown-toc --bullet 1. --stdout chapter.md
  r8-markdown-toc --stdin < chapter.md
  r8-markdown-toc --stdin --format json < chapter.md
`;

export const OUTPUT_FORMATS = ["markdown", "json"] as const;

export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export function isOutputFormat(value: string): value is OutputFormat {
  return (OUTPUT_FORMATS as readonly string[]).includes(value);
}

export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}

export interface CliArgs {
  help: boolean;
  version: boolean;
  check: boolean;
  lint: boolean;
  stdout: boolean;
  stdin: boolean;
  format: OutputFormat;
  skipTitle: boolean;
  minLevel: number;
  maxLevel: number;
  minDepth: number;
  maxDepth: number;
  exclude: string[];
  bullet: Bullet;
  startMarker: string;
  endMarker: string;
  files: string[];
}

export interface CliIo {
  readFile(filePath: string): string;
  readStdin(): string;
  writeStdout(text: string): void;
  writeStderr(text: string): void;
  writeFile(filePath: string, text: string): void;
}

const defaultIo: CliIo = {
  readFile(filePath: string): string {
    return readFileSync(filePath, "utf8");
  },
  readStdin(): string {
    return readFileSync(0, "utf8");
  },
  writeStdout(text: string): void {
    process.stdout.write(text);
  },
  writeStderr(text: string): void {
    process.stderr.write(text);
  },
  writeFile(filePath: string, text: string): void {
    writeFileSync(filePath, text, "utf8");
  },
};

function baseArgs(): CliArgs {
  return {
    help: false,
    version: false,
    check: false,
    lint: false,
    stdout: false,
    stdin: false,
    format: "markdown",
    skipTitle: false,
    minLevel: 1,
    maxLevel: 6,
    minDepth: 1,
    maxDepth: 6,
    exclude: [],
    bullet: "-",
    startMarker: DEFAULT_START,
    endMarker: DEFAULT_END,
    files: [],
  };
}

function hasFlagBeforeEnd(argv: readonly string[], flag: string): boolean {
  for (const arg of argv) {
    if (arg === "--") {
      return false;
    }
    if (arg === flag) {
      return true;
    }
  }
  return false;
}

function hasHelpFlag(argv: readonly string[]): boolean {
  for (const arg of argv) {
    if (arg === "--") {
      return false;
    }
    if (arg === "--help" || arg === "-h") {
      return true;
    }
  }
  return false;
}

function readOptionValue(flag: string, arg: string, argv: readonly string[], index: number): string {
  const prefix = `${flag}=`;
  if (arg.startsWith(prefix)) {
    const value = arg.slice(prefix.length);
    if (value.length === 0) {
      throw new CliError(`missing value for ${flag}`);
    }
    return value;
  }
  const value = argv[index + 1];
  if (value === undefined || isFlagToken(value)) {
    throw new CliError(`missing value for ${flag}`);
  }
  return value;
}

function isFlagToken(value: string): boolean {
  return value.startsWith("--") || /^-[A-Za-z]/.test(value);
}

function parseLevel(flag: string, value: string): number {
  if (!/^[1-6]$/.test(value)) {
    throw new CliError(`${flag} expects an integer from 1 to 6, got ${value}`);
  }
  return Number(value);
}

function parseMarker(flag: string, value: string): string {
  if (value.includes("\n") || value.includes("\r")) {
    throw new CliError(`${flag} expects a non-empty single-line marker`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new CliError(`${flag} expects a non-empty single-line marker`);
  }
  return trimmed;
}

function parseFormat(value: string): OutputFormat {
  if (isOutputFormat(value)) {
    return value;
  }
  throw new CliError(`--format expects markdown or json, got ${value}`);
}

function parseExclude(value: string): string {
  if (value.length === 0) {
    throw new CliError("--exclude expects a regular expression");
  }
  try {
    compileExclude([value]);
  } catch (error) {
    if (error instanceof TocError) {
      throw new CliError(error.message);
    }
    throw error;
  }
  return value;
}

function rejectValue(flag: string, arg: string): void {
  if (arg.startsWith(`${flag}=`)) {
    throw new CliError(`${flag} does not take a value`);
  }
}

export function parseArgs(argv: readonly string[]): CliArgs {
  if (hasHelpFlag(argv)) {
    return { ...baseArgs(), help: true };
  }
  if (hasFlagBeforeEnd(argv, "--version")) {
    return { ...baseArgs(), version: true };
  }

  const args = baseArgs();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) {
      continue;
    }
    if (arg === "--") {
      args.files.push(...argv.slice(index + 1));
      break;
    }
    if (arg.startsWith("--version=")) {
      throw new CliError("--version does not take a value");
    }
    if (arg.startsWith("--help=")) {
      throw new CliError("--help does not take a value");
    }
    if (arg === "--check") {
      args.check = true;
      continue;
    }
    rejectValue("--check", arg);
    if (arg === "--lint") {
      args.lint = true;
      continue;
    }
    rejectValue("--lint", arg);
    if (arg === "--stdout") {
      args.stdout = true;
      continue;
    }
    rejectValue("--stdout", arg);
    if (arg === "--stdin") {
      args.stdin = true;
      continue;
    }
    rejectValue("--stdin", arg);
    if (arg === "--format" || arg.startsWith("--format=")) {
      const value = readOptionValue("--format", arg, argv, index);
      if (arg === "--format") {
        index += 1;
      }
      args.format = parseFormat(value);
      continue;
    }
    if (arg === "--skip-title") {
      args.skipTitle = true;
      continue;
    }
    rejectValue("--skip-title", arg);
    if (arg === "--min-level" || arg.startsWith("--min-level=")) {
      const value = readOptionValue("--min-level", arg, argv, index);
      if (arg === "--min-level") {
        index += 1;
      }
      args.minLevel = parseLevel("--min-level", value);
      continue;
    }
    if (arg === "--max-level" || arg.startsWith("--max-level=")) {
      const value = readOptionValue("--max-level", arg, argv, index);
      if (arg === "--max-level") {
        index += 1;
      }
      args.maxLevel = parseLevel("--max-level", value);
      continue;
    }
    if (arg === "--min-depth" || arg.startsWith("--min-depth=")) {
      const value = readOptionValue("--min-depth", arg, argv, index);
      if (arg === "--min-depth") {
        index += 1;
      }
      args.minDepth = parseLevel("--min-depth", value);
      continue;
    }
    if (arg === "--max-depth" || arg.startsWith("--max-depth=")) {
      const value = readOptionValue("--max-depth", arg, argv, index);
      if (arg === "--max-depth") {
        index += 1;
      }
      args.maxDepth = parseLevel("--max-depth", value);
      continue;
    }
    if (arg === "--exclude" || arg.startsWith("--exclude=")) {
      const value = readOptionValue("--exclude", arg, argv, index);
      if (arg === "--exclude") {
        index += 1;
      }
      args.exclude.push(parseExclude(value));
      continue;
    }
    if (arg === "--bullet" || arg.startsWith("--bullet=")) {
      const value = readOptionValue("--bullet", arg, argv, index);
      if (arg === "--bullet") {
        index += 1;
      }
      if (!isBullet(value)) {
        throw new CliError(`--bullet expects -, *, +, or 1., got ${value}`);
      }
      args.bullet = value;
      continue;
    }
    if (arg === "--numbered") {
      args.bullet = "1.";
      continue;
    }
    rejectValue("--numbered", arg);
    if (arg === "--start" || arg.startsWith("--start=")) {
      const value = readOptionValue("--start", arg, argv, index);
      if (arg === "--start") {
        index += 1;
      }
      args.startMarker = parseMarker("--start", value);
      continue;
    }
    if (arg === "--end" || arg.startsWith("--end=")) {
      const value = readOptionValue("--end", arg, argv, index);
      if (arg === "--end") {
        index += 1;
      }
      args.endMarker = parseMarker("--end", value);
      continue;
    }
    if (arg.startsWith("-") && arg !== "-") {
      throw new CliError(`unknown option: ${arg}`);
    }
    args.files.push(arg);
  }

  if (args.minLevel > args.maxLevel) {
    throw new CliError("--min-level cannot be greater than --max-level");
  }
  if (args.minDepth > args.maxDepth) {
    throw new CliError("--min-depth cannot be greater than --max-depth");
  }
  if (args.startMarker === args.endMarker) {
    throw new CliError("--start and --end must be different");
  }
  if (args.check && args.stdout) {
    throw new CliError("--check cannot be combined with --stdout");
  }
  if (args.lint && args.check) {
    throw new CliError("--lint cannot be combined with --check");
  }
  if (args.lint && args.stdout) {
    throw new CliError("--lint cannot be combined with --stdout");
  }
  if (args.lint && args.format === "json") {
    throw new CliError("--lint cannot be combined with --format json");
  }
  if (args.stdin && args.files.length > 0) {
    throw new CliError("pass files or --stdin, not both");
  }
  return args;
}

function optionsFromArgs(args: CliArgs): TocOptions {
  return {
    minLevel: args.minLevel,
    maxLevel: args.maxLevel,
    minDepth: args.minDepth,
    maxDepth: args.maxDepth,
    exclude: args.exclude,
    bullet: args.bullet,
    skipTitle: args.skipTitle,
    startMarker: args.startMarker,
    endMarker: args.endMarker,
  };
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const { code } = error;
  return typeof code === "string" ? code : undefined;
}

function unreadableReason(code: "EACCES" | "EPERM" | "EIO"): string {
  return code === "EIO" ? "input/output error" : "permission denied";
}

function readInput(io: CliIo, filePath: string): string {
  try {
    return io.readFile(filePath);
  } catch (error) {
    if (error instanceof CliError || error instanceof TocError) {
      throw error;
    }
    const code = errorCode(error);
    if (code === "ENOENT") {
      throw new CliError(`input file not found: ${filePath}`);
    }
    if (code === "EISDIR") {
      throw new CliError(`input file is a directory: ${filePath}`);
    }
    if (code === "EACCES" || code === "EPERM" || code === "EIO") {
      throw new CliError(`unreadable input file: ${filePath} (${unreadableReason(code)})`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`cannot read input file ${filePath}: ${detail}`);
  }
}

function assertText(text: string, label: string): void {
  if (text.includes("\0")) {
    throw new CliError(`binary ${label}`);
  }
}

function readTextFile(io: CliIo, filePath: string): string {
  const text = readInput(io, filePath);
  assertText(text, `input file: ${filePath}`);
  return text;
}

function readStandardInput(io: CliIo): string {
  try {
    const text = io.readStdin();
    assertText(text, "standard input");
    return text;
  } catch (error) {
    if (error instanceof CliError || error instanceof TocError) {
      throw error;
    }
    const code = errorCode(error);
    if (code === "EACCES" || code === "EPERM" || code === "EIO") {
      throw new CliError(`unreadable standard input (${unreadableReason(code)})`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`cannot read standard input: ${detail}`);
  }
}

function writeOutput(io: CliIo, filePath: string, text: string): void {
  try {
    io.writeFile(filePath, text);
  } catch (error) {
    if (error instanceof CliError || error instanceof TocError) {
      throw error;
    }
    const code = errorCode(error);
    if (code === "EISDIR") {
      throw new CliError(`output file is a directory: ${filePath}`);
    }
    if (code === "ENOENT") {
      throw new CliError(`cannot create output file: ${filePath}`);
    }
    if (code === "EACCES" || code === "EPERM") {
      throw new CliError(`permission denied writing output file: ${filePath}`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`cannot write output file ${filePath}: ${detail}`);
  }
}

function renderSource(text: string, options: TocOptions): string {
  return updateMarkdown(text, options).markdown;
}

function jsonRecord(source: string, text: string, options: TocOptions): TocJsonRecord {
  const updated = updateMarkdown(text, options);
  return {
    source,
    changed: updated.changed,
    headings: updated.headings,
    markdown: updated.markdown,
  };
}

export function main(argv: readonly string[], io: CliIo = defaultIo): number {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      io.writeStdout(HELP_TEXT);
      return 0;
    }
    if (args.version) {
      io.writeStdout(`r8-markdown-toc ${VERSION}\n`);
      return 0;
    }
    if (args.files.length === 0 && !args.stdin) {
      io.writeStderr("r8-markdown-toc: no input files\n");
      io.writeStderr('Pass a file or --stdin. Try "r8-markdown-toc --help" for usage.\n');
      return 1;
    }

    const options = optionsFromArgs(args);
    if (args.lint) {
      let failed = false;
      const report = (label: string, text: string): void => {
        for (const issue of lintMarkdown(text, options)) {
          failed = true;
          io.writeStderr(`${label}:${issue.line}: ${issue.message}\n`);
        }
      };
      if (args.stdin) {
        report("stdin", readStandardInput(io));
      } else {
        for (const filePath of args.files) {
          report(filePath, readTextFile(io, filePath));
        }
      }
      return failed ? 1 : 0;
    }
    if (args.format === "json") {
      const records: TocJsonRecord[] = [];
      if (args.stdin) {
        records.push(jsonRecord("stdin", readStandardInput(io), options));
      } else {
        for (const filePath of args.files) {
          records.push(jsonRecord(filePath, readTextFile(io, filePath), options));
        }
      }
      io.writeStdout(formatTocJson(records));
      if (args.check && records.some((record) => record.changed)) {
        return 1;
      }
      return 0;
    }
    if (args.stdin) {
      const text = readStandardInput(io);
      const updated = updateMarkdown(text, options);
      if (args.check) {
        if (updated.changed) {
          io.writeStderr("standard input: table of contents is out of date\n");
          return 1;
        }
        return 0;
      }
      io.writeStdout(updated.markdown);
      return 0;
    }

    if (args.stdout) {
      const parts: string[] = [];
      for (const filePath of args.files) {
        parts.push(renderSource(readTextFile(io, filePath), options));
      }
      io.writeStdout(parts.join(""));
      return 0;
    }

    let stale = false;
    for (const filePath of args.files) {
      const updated = updateMarkdown(readTextFile(io, filePath), options);
      if (args.check) {
        if (updated.changed) {
          stale = true;
          io.writeStderr(`${filePath}: table of contents is out of date\n`);
        }
        continue;
      }
      if (updated.changed) {
        writeOutput(io, filePath, updated.markdown);
        io.writeStdout(`updated ${filePath}\n`);
      }
    }
    return stale ? 1 : 0;
  } catch (error) {
    if (error instanceof CliError || error instanceof TocError) {
      io.writeStderr(`r8-markdown-toc: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entry);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  process.exitCode = main(process.argv.slice(2));
}

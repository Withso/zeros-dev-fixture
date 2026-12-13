#!/usr/bin/env node

import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_END,
  DEFAULT_START,
  TocError,
  checkIndex,
  checkMarkdown,
  compileExclude,
  compileInclude,
  formatCheckReport,
  formatLintJson,
  isBullet,
  isCheckFormat,
  isTocStyle,
  type Bullet,
  fixHeadingLinks,
  fixSkippedHeadings,
  lintDocuments,
  renderFolderIndex,
  stripMarkdown,
  unifiedDiff,
  updateMarkdown,
  type CheckFormat,
  type CheckReport,
  type IndexSource,
  type LintSource,
  type TocOptions,
  type TocStyle,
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

export const HELP_TEXT = `Usage: r12-markdown-toc [options] [file...]

Insert or update a table of contents in Markdown files.

Options:
  --check                Do not write. Exit 1 if a table of contents would change
  --format <name>        With --check, report stale files as json or markdown
  --lint                 Report skipped levels, empty headings, repeated headings, and duplicate titles. Do not write
  --json                 Print --lint results as JSON on standard output
  --fix                  Raise skipped headings so each one is only one level deeper than the previous heading
  --dry-run              Print a unified diff and do not write files
  --fix-links            Rewrite broken same-file heading links to the closest anchor
  --check-links          Report those broken links and do not write
  --strip                Remove the table of contents and do not insert a new one
  --stdout               Print updated Markdown instead of editing files
  --stdin                Read one Markdown document from standard input and write the result to standard output
  --min-level <N>        Smallest heading level to include, from 1 to 6 (default: 1)
  --max-level <N>        Largest heading level to include, from 1 to 6 (default: 6)
  --min-depth <N>        Shallowest nested list level to include, from 1 to 6 (default: 1)
  --max-depth <N>        Deepest nested list level to include, from 1 to 6 (default: 6)
  --toc-style <name>     List style: bullets (default) or numbers
  --bullet <marker>      List marker: -, *, +, or 1. (default: -)
  --numbered             Number the list. Same as --bullet 1.
  --include <pattern>    Keep headings whose text matches this regular expression
  --exclude <pattern>    Omit headings whose text matches this regular expression
  --ignore-case          Match --include and --exclude patterns without case
  --skip-title           Omit the first heading when it is a level-1 title
  --skip-details         Omit headings inside an HTML details element
  --start <text>         Opening marker line (default: ${DEFAULT_START})
  --end <text>           Closing marker line (default: ${DEFAULT_END})
  --contents <text>      Line placed inside the table of contents, before the list
  --insert-after <text>  Insert a new table of contents after this exact line
  --links-only           Write one index of links for a folder or file list
  --title <text>         Heading for the --links-only index (default: Index)
  --output <file>        Index file written by --links-only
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

--check --format json and --check --format markdown print which files are
out of date and why. The report goes to standard output. JSON is an array
of file, reason, message, and details. Markdown is one section per file.
A missing table of contents lists the entries that would be added. A stale
list names each unexpected and missing entry. Current files are omitted.
With --links-only, the report describes the index file. The command still
exits 1 when any file is out of date, and it never writes. --format
requires --check.

--dry-run prints a unified diff of the Markdown that would be written and
does not edit files. An unchanged file produces no diff. With --fix, the
diff is the heading repair. Without it, the diff is the table-of-contents
update. --insert-after
places a new table of contents after the first line whose trimmed text
equals <text>. Lines inside fenced code or an HTML comment are not
markers. When the file already has a table-of-contents region, that region
is updated where it stands. --dry-run cannot be combined with --check or
--stdout.

--contents places one line after the opening marker and before the list.
A blank line separates that label from the entries. The label stays inside
the markers, so it is not listed as a heading. A table of contents without
that line is out of date. --contents cannot be combined with --links-only,
--lint, --fix, or --fix-links.

--links-only writes a standalone index instead of editing the Markdown
files. Pass a directory, a list of files, or both. A directory contributes
its Markdown files, sorted by name, and does not look in subfolders. Each
file is a link. Its other headings are nested under that link. --title sets
the index heading. The default title is Index. --output writes the index.
--stdout prints it instead. --check compares --output and exits 1 when the
index is missing or different. --dry-run prints a diff against --output.
--title and --output require --links-only. --links-only cannot be combined
with --insert-after.

--lint reports heading problems and does not write. Each line on standard
error is "<file>:<line>: <message>". It exits 1 when it finds any. An empty
heading has no visible text. A heading skips a level when it is more than
one level deeper than the heading before it. The first heading does not
skip. A duplicate heading is the same visible text more than once in one
file. Matching is case-sensitive, and an empty heading is not repeated
under that rule. A duplicate title is the same level-1 text in more than one file.
--json prints those results as JSON instead. A directory contributes its
Markdown files, sorted by name, and does not look in subfolders. --lint
cannot be combined with --check, --stdout, --dry-run, --links-only, or
--insert-after. --json requires --lint.

--fix raises each skipped heading so it is only one level deeper than the
heading before it, using that repaired level for the next heading. An h1
followed by an h3 and then an h5 becomes h1, h2, h3. Empty headings stay
empty. Headings inside fenced code, comments, and the table of contents are
left unchanged, and the table of contents itself is not rewritten. Changed
files are reported as "updated <file>". --fix --dry-run prints the repair
as a diff and does not write. --fix cannot be combined with --check,
--lint, --stdout, --links-only, --fix-links, --format, or --insert-after.

--fix-links rewrites a broken link whose target is a heading in the same
file. The new target is the heading anchor with the smallest edit distance.
When two anchors are equally close, the earlier heading wins. An anchor that
already matches is left alone, as are links to other files, images, and
links inside code or the table of contents. Each change is printed as
"<file>:<line>: #old -> #new". The file is written only when a link changes.
--check-links reports the same links and does not write. Each line on
standard error is "<file>:<line>: #old -> #new". It exits 1 when it finds
any. A directory contributes its Markdown files, sorted by name, and does
not look in subfolders. --check-links cannot be combined with --check,
--lint, --fix, --fix-links, --stdout, --dry-run, or --links-only.

--strip removes the table of contents and does not insert a new one. A
blank line left on both sides of the region is collapsed. A file with no
region is left unchanged. --check exits 1 when a region is present and does
not write. --dry-run prints the removal as a diff. --stdout and --stdin
write the stripped document to standard output. --strip cannot be combined
with --lint, --fix, --fix-links, --check-links, --links-only, --contents,
--insert-after, or --format.

--fix-links cannot be combined with --check, --lint, --links-only,
--stdout, --dry-run, or --insert-after.

--stdin reads one Markdown document from standard input and writes the
result to standard output. It does not take file arguments. --check prints
"standard input: table of contents is out of date" when that document would
change. --check --format, --lint, --dry-run, and --check-links label it "stdin". --fix
writes the repaired document to standard output. With --dry-run, the diff
is labeled stdin. --stdin cannot be combined with --links-only or
--fix-links.

Without --stdout or --check, a file is written only when its contents would
change. Each written path is reported as "updated <file>". The original
final newline is preserved. An empty file is given one.

Headings are ATX (# through ######) and setext (a paragraph followed by a
line of === or ---). A setext paragraph may span several lines; those lines
are joined with spaces. A blank line ends the paragraph. Headings inside
fenced code, indented code, block quotes, lists, HTML comments, and an
existing table of contents are ignored.

Link text is the heading with inline Markdown removed. The fragment is a
GitHub-style slug: lowercase, punctuation removed, spaces turned into
hyphens. Repeated slugs end in -1, -2, and so on, including a heading whose
text already ends in that suffix. Slugs count every heading, including
headings left out by --skip-title, --min-depth, --max-depth, --skip-details,
--include, --exclude, or the level range. An empty heading is labeled "(empty)".

--skip-details omits a heading when an HTML details element is already open
at the start of its line. The line that opens details can still be a heading.
Tags inside fenced code or an HTML comment do not open or close the element.
An omitted heading stays in the document and still uses its anchor.

--include keeps a heading only when its visible text matches the regular
expression. With no --include pattern, every heading is eligible. Repeat
--include to combine patterns. A heading is eligible when any pattern
matches. --exclude then drops a heading when its visible text matches.
The pattern is not anchored, so "Draft" also matches "Draft notes". Use ^
and $ to match the whole heading. Repeat --exclude to combine patterns. A
heading is omitted when any exclude pattern matches. Matching is
case-sensitive unless --ignore-case is set. --ignore-case does not take a
value.

The list is nested. --toc-style bullets, the default, uses "-". --bullet
sets the marker to "-", "*", "+", or "1.". --numbered is the same as
--bullet 1. The last of --toc-style, --bullet, and --numbered wins.
--toc-style numbers uses "1.", "2.", and so on. Each deeper heading is indented under
its parent. Depth 1 is the shallowest heading that remains after the other
filters, including --include and --exclude. --min-depth 1 keeps that top
level. --min-depth 2 drops it and indents the list again from what remains.
--max-depth 1 keeps only the top
level. --max-depth 2 adds one nested level. The defaults, 1 and 6, keep
every nested level. --min-depth cannot be greater than --max-depth.
--min-level cannot be greater than --max-level. The last value wins when
an option is repeated, except
--exclude and --include, which add a pattern. --check, --lint, --json, --fix, --fix-links,
--stdout, --stdin, --numbered, --ignore-case, --skip-details, and --skip-title do not take values.

Paths are relative to the current working directory. A file or standard
input that contains a null byte is binary and is rejected. Pass -- before a
path that starts with a dash.

Examples:
  r12-markdown-toc README.md
  r12-markdown-toc --check docs/guide.md docs/api.md
  r12-markdown-toc --check --format json docs/guide.md
  r12-markdown-toc --check --format markdown docs/guide.md
  r12-markdown-toc --min-level 2 --skip-title README.md
  r12-markdown-toc --max-depth 2 chapter.md
  r12-markdown-toc --min-depth 2 --max-depth 3 chapter.md
  r12-markdown-toc --toc-style numbers --exclude '^Draft' chapter.md
  r12-markdown-toc --include '^API' --exclude 'Internal' chapter.md
  r12-markdown-toc --ignore-case --include '^api' chapter.md
  r12-markdown-toc --skip-details chapter.md
  r12-markdown-toc --bullet '*' chapter.md
  r12-markdown-toc --numbered chapter.md
  r12-markdown-toc --contents '## Contents' chapter.md
  r12-markdown-toc --insert-after '<!-- toc -->' chapter.md
  r12-markdown-toc --dry-run chapter.md
  r12-markdown-toc --fix --dry-run chapter.md
  r12-markdown-toc --fix chapter.md
  r12-markdown-toc --fix-links chapter.md
  r12-markdown-toc --check-links chapter.md
  r12-markdown-toc --strip chapter.md
  r12-markdown-toc --lint docs/
  r12-markdown-toc --lint --json chapter.md
  r12-markdown-toc --links-only --title Docs --output index.md docs/
  r12-markdown-toc --stdout chapter.md
  r12-markdown-toc --stdin < chapter.md
  r12-markdown-toc --check --stdin < chapter.md
`;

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
  format?: CheckFormat;
  lint: boolean;
  json: boolean;
  dryRun: boolean;
  fix: boolean;
  fixLinks: boolean;
  checkLinks: boolean;
  strip: boolean;
  stdout: boolean;
  stdin: boolean;
  linksOnly: boolean;
  title: string;
  outputPath?: string;
  insertAfter?: string;
  contents?: string;
  skipTitle: boolean;
  skipDetails: boolean;
  minLevel: number;
  maxLevel: number;
  minDepth: number;
  maxDepth: number;
  tocStyle: TocStyle;
  bullet: Bullet;
  include: string[];
  exclude: string[];
  ignoreCase: boolean;
  startMarker: string;
  endMarker: string;
  files: string[];
}

export interface CliIo {
  readFile(filePath: string): string;
  writeStdout(text: string): void;
  writeStderr(text: string): void;
  writeFile(filePath: string, text: string): void;
  readStdin?(): string;
}

const defaultIo: CliIo = {
  readFile(filePath: string): string {
    return readFileSync(filePath, "utf8");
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
  readStdin(): string {
    return readFileSync(0, "utf8");
  },
};

function baseArgs(): CliArgs {
  return {
    help: false,
    version: false,
    check: false,
    lint: false,
    json: false,
    dryRun: false,
    fix: false,
    fixLinks: false,
    checkLinks: false,
    strip: false,
    stdout: false,
    stdin: false,
    linksOnly: false,
    title: "Index",
    skipTitle: false,
    skipDetails: false,
    minLevel: 1,
    maxLevel: 6,
    minDepth: 1,
    maxDepth: 6,
    tocStyle: "bullets",
    bullet: "-",
    include: [],
    exclude: [],
    ignoreCase: false,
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
  if (value === undefined || value.startsWith("--") || /^-[A-Za-z]/.test(value)) {
    throw new CliError(`missing value for ${flag}`);
  }
  return value;
}

function parseLevel(flag: string, value: string): number {
  if (!/^[1-6]$/.test(value)) {
    throw new CliError(`${flag} expects an integer from 1 to 6, got ${value}`);
  }
  return Number(value);
}

function parseFormat(value: string): CheckFormat {
  if (isCheckFormat(value)) {
    return value;
  }
  throw new CliError(`--format expects json or markdown, got ${value}`);
}

function parseBullet(value: string): Bullet {
  if (isBullet(value)) {
    return value;
  }
  throw new CliError(`--bullet expects -, *, +, or 1., got ${value}`);
}

function parseStyle(value: string): TocStyle {
  if (isTocStyle(value)) {
    return value;
  }
  throw new CliError(`--toc-style expects bullets or numbers, got ${value}`);
}

function parsePattern(kind: "include" | "exclude", value: string): string {
  try {
    if (kind === "include") {
      compileInclude([value]);
    } else {
      compileExclude([value]);
    }
  } catch (error) {
    if (error instanceof TocError) {
      throw new CliError(error.message);
    }
    throw error;
  }
  return value;
}

function parseMarker(flag: string, value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || value.includes("\n") || value.includes("\r")) {
    throw new CliError(`${flag} expects a non-empty single-line marker`);
  }
  return trimmed;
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
    if (arg === "--format" || arg.startsWith("--format=")) {
      const value = readOptionValue("--format", arg, argv, index);
      if (arg === "--format") {
        index += 1;
      }
      args.format = parseFormat(value);
      continue;
    }
    if (arg === "--lint") {
      args.lint = true;
      continue;
    }
    rejectValue("--lint", arg);
    if (arg === "--json") {
      args.json = true;
      continue;
    }
    rejectValue("--json", arg);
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
    if (arg === "--dry-run") {
      args.dryRun = true;
      continue;
    }
    rejectValue("--dry-run", arg);
    if (arg === "--fix") {
      args.fix = true;
      continue;
    }
    rejectValue("--fix", arg);
    if (arg === "--fix-links") {
      args.fixLinks = true;
      continue;
    }
    rejectValue("--fix-links", arg);
    if (arg === "--check-links") {
      args.checkLinks = true;
      continue;
    }
    rejectValue("--check-links", arg);
    if (arg === "--strip") {
      args.strip = true;
      continue;
    }
    rejectValue("--strip", arg);
    if (arg === "--links-only") {
      args.linksOnly = true;
      continue;
    }
    rejectValue("--links-only", arg);
    if (arg === "--skip-title") {
      args.skipTitle = true;
      continue;
    }
    rejectValue("--skip-title", arg);
    if (arg === "--skip-details") {
      args.skipDetails = true;
      continue;
    }
    rejectValue("--skip-details", arg);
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
    if (arg === "--toc-style" || arg.startsWith("--toc-style=")) {
      const value = readOptionValue("--toc-style", arg, argv, index);
      if (arg === "--toc-style") {
        index += 1;
      }
      args.tocStyle = parseStyle(value);
      args.bullet = args.tocStyle === "numbers" ? "1." : "-";
      continue;
    }
    if (arg === "--bullet" || arg.startsWith("--bullet=")) {
      const value = readOptionValue("--bullet", arg, argv, index);
      if (arg === "--bullet") {
        index += 1;
      }
      args.bullet = parseBullet(value);
      args.tocStyle = args.bullet === "1." ? "numbers" : "bullets";
      continue;
    }
    if (arg === "--numbered") {
      args.bullet = "1.";
      args.tocStyle = "numbers";
      continue;
    }
    rejectValue("--numbered", arg);
    if (arg === "--ignore-case") {
      args.ignoreCase = true;
      continue;
    }
    rejectValue("--ignore-case", arg);
    if (arg === "--include" || arg.startsWith("--include=")) {
      const value = readOptionValue("--include", arg, argv, index);
      if (arg === "--include") {
        index += 1;
      }
      args.include.push(parsePattern("include", value));
      continue;
    }
    if (arg === "--exclude" || arg.startsWith("--exclude=")) {
      const value = readOptionValue("--exclude", arg, argv, index);
      if (arg === "--exclude") {
        index += 1;
      }
      args.exclude.push(parsePattern("exclude", value));
      continue;
    }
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
    if (arg === "--insert-after" || arg.startsWith("--insert-after=")) {
      const value = readOptionValue("--insert-after", arg, argv, index);
      if (arg === "--insert-after") {
        index += 1;
      }
      args.insertAfter = parseMarker("--insert-after", value);
      continue;
    }
    if (arg === "--contents" || arg.startsWith("--contents=")) {
      const value = readOptionValue("--contents", arg, argv, index);
      if (arg === "--contents") {
        index += 1;
      }
      args.contents = parseMarker("--contents", value);
      continue;
    }
    if (arg === "--title" || arg.startsWith("--title=")) {
      const value = readOptionValue("--title", arg, argv, index);
      if (arg === "--title") {
        index += 1;
      }
      if (value.trim().length === 0 || value.includes("\n") || value.includes("\r")) {
        throw new CliError("--title expects a non-empty single-line heading");
      }
      args.title = value.trim();
      continue;
    }
    if (arg === "--output" || arg.startsWith("--output=")) {
      const value = readOptionValue("--output", arg, argv, index);
      if (arg === "--output") {
        index += 1;
      }
      if (value.trim().length === 0) {
        throw new CliError("--output expects a file path");
      }
      args.outputPath = value;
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
  if (args.lint && args.check) {
    throw new CliError("--lint cannot be combined with --check");
  }
  if (args.lint && args.stdout) {
    throw new CliError("--lint cannot be combined with --stdout");
  }
  if (args.lint && args.dryRun) {
    throw new CliError("--lint cannot be combined with --dry-run");
  }
  if (args.lint && args.linksOnly) {
    throw new CliError("--lint cannot be combined with --links-only");
  }
  if (args.lint && args.insertAfter !== undefined) {
    throw new CliError("--insert-after cannot be combined with --lint");
  }
  if (args.json && !args.lint) {
    throw new CliError("--json requires --lint");
  }
  if (args.check && args.stdout) {
    throw new CliError("--check cannot be combined with --stdout");
  }
  if (args.dryRun && args.check) {
    throw new CliError("--dry-run cannot be combined with --check");
  }
  if (args.dryRun && args.stdout) {
    throw new CliError("--dry-run cannot be combined with --stdout");
  }
  if (args.format !== undefined && !args.check) {
    throw new CliError("--format requires --check");
  }
  if (args.fix && args.check) {
    throw new CliError("--fix cannot be combined with --check");
  }
  if (args.fix && args.lint) {
    throw new CliError("--fix cannot be combined with --lint");
  }
  if (args.fix && args.stdout) {
    throw new CliError("--fix cannot be combined with --stdout");
  }
  if (args.fix && args.linksOnly) {
    throw new CliError("--fix cannot be combined with --links-only");
  }
  if (args.fix && args.fixLinks) {
    throw new CliError("--fix cannot be combined with --fix-links");
  }
  if (args.fix && args.insertAfter !== undefined) {
    throw new CliError("--insert-after cannot be combined with --fix");
  }
  if (args.fix && args.format !== undefined) {
    throw new CliError("--fix cannot be combined with --format");
  }
  if (args.checkLinks && args.check) {
    throw new CliError("--check-links cannot be combined with --check");
  }
  if (args.checkLinks && args.lint) {
    throw new CliError("--check-links cannot be combined with --lint");
  }
  if (args.checkLinks && args.fix) {
    throw new CliError("--check-links cannot be combined with --fix");
  }
  if (args.checkLinks && args.fixLinks) {
    throw new CliError("--check-links cannot be combined with --fix-links");
  }
  if (args.checkLinks && args.stdout) {
    throw new CliError("--check-links cannot be combined with --stdout");
  }
  if (args.checkLinks && args.dryRun) {
    throw new CliError("--check-links cannot be combined with --dry-run");
  }
  if (args.checkLinks && args.linksOnly) {
    throw new CliError("--check-links cannot be combined with --links-only");
  }
  if (args.strip && args.lint) {
    throw new CliError("--strip cannot be combined with --lint");
  }
  if (args.strip && args.fix) {
    throw new CliError("--strip cannot be combined with --fix");
  }
  if (args.strip && args.fixLinks) {
    throw new CliError("--strip cannot be combined with --fix-links");
  }
  if (args.strip && args.checkLinks) {
    throw new CliError("--strip cannot be combined with --check-links");
  }
  if (args.strip && args.linksOnly) {
    throw new CliError("--strip cannot be combined with --links-only");
  }
  if (args.strip && args.contents !== undefined) {
    throw new CliError("--strip cannot be combined with --contents");
  }
  if (args.strip && args.insertAfter !== undefined) {
    throw new CliError("--strip cannot be combined with --insert-after");
  }
  if (args.strip && args.format !== undefined) {
    throw new CliError("--strip cannot be combined with --format");
  }
  if (args.fixLinks && args.check) {
    throw new CliError("--fix-links cannot be combined with --check");
  }
  if (args.fixLinks && args.lint) {
    throw new CliError("--fix-links cannot be combined with --lint");
  }
  if (args.fixLinks && args.linksOnly) {
    throw new CliError("--fix-links cannot be combined with --links-only");
  }
  if (args.fixLinks && args.stdout) {
    throw new CliError("--fix-links cannot be combined with --stdout");
  }
  if (args.fixLinks && args.dryRun) {
    throw new CliError("--fix-links cannot be combined with --dry-run");
  }
  if (args.fixLinks && args.insertAfter !== undefined) {
    throw new CliError("--insert-after cannot be combined with --fix-links");
  }
  if (args.linksOnly && args.insertAfter !== undefined) {
    throw new CliError("--insert-after cannot be combined with --links-only");
  }
  if (args.contents !== undefined && args.linksOnly) {
    throw new CliError("--contents cannot be combined with --links-only");
  }
  if (args.contents !== undefined && args.lint) {
    throw new CliError("--contents cannot be combined with --lint");
  }
  if (args.contents !== undefined && args.fix) {
    throw new CliError("--contents cannot be combined with --fix");
  }
  if (args.contents !== undefined && args.fixLinks) {
    throw new CliError("--contents cannot be combined with --fix-links");
  }
  if (!args.linksOnly && args.outputPath !== undefined) {
    throw new CliError("--output requires --links-only");
  }
  if (!args.linksOnly && args.title !== "Index") {
    throw new CliError("--title requires --links-only");
  }
  if (args.linksOnly && args.outputPath !== undefined && args.stdout) {
    throw new CliError("--output cannot be combined with --stdout");
  }
  if (args.linksOnly && args.outputPath === undefined && !args.stdout && !args.dryRun) {
    throw new CliError("--links-only requires --output or --stdout");
  }
  if (args.linksOnly && (args.check || args.dryRun) && args.outputPath === undefined) {
    throw new CliError("--links-only with --check or --dry-run requires --output");
  }
  if (args.stdin && args.files.length > 0) {
    throw new CliError("pass files or --stdin, not both");
  }
  if (args.stdin && args.linksOnly) {
    throw new CliError("--stdin cannot be combined with --links-only");
  }
  if (args.stdin && args.fixLinks) {
    throw new CliError("--stdin cannot be combined with --fix-links");
  }
  return args;
}

function optionsFromArgs(args: CliArgs): TocOptions {
  return {
    minLevel: args.minLevel,
    maxLevel: args.maxLevel,
    minDepth: args.minDepth,
    maxDepth: args.maxDepth,
    tocStyle: args.tocStyle,
    bullet: args.bullet,
    include: args.include,
    exclude: args.exclude,
    ignoreCase: args.ignoreCase,
    skipTitle: args.skipTitle,
    skipDetails: args.skipDetails,
    insertAfter: args.insertAfter,
    contents: args.contents,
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

function listMarkdown(directory: string): string[] {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT") {
      throw new CliError(`input file not found: ${directory}`);
    }
    if (code === "ENOTDIR") {
      throw new CliError(`input file is not a directory: ${directory}`);
    }
    if (code === "EACCES" || code === "EPERM") {
      throw new CliError(`unreadable input file: ${directory} (permission denied)`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`cannot read input file ${directory}: ${detail}`);
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".md"))
    .map((entry) => join(directory, entry.name))
    .sort((left, right) => left.localeCompare(right));
}

function isDirectory(filePath: string): boolean {
  try {
    return statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}

function expandInputs(paths: readonly string[], outputPath: string | undefined): string[] {
  const files: string[] = [];
  for (const filePath of paths) {
    if (isDirectory(filePath)) {
      files.push(...listMarkdown(filePath));
    } else {
      files.push(filePath);
    }
  }
  if (outputPath === undefined) {
    return files;
  }
  return files.filter((filePath) => relative(filePath, outputPath) !== "");
}

function indexHref(outputPath: string | undefined, filePath: string): string {
  const href = outputPath === undefined ? filePath : relative(dirname(outputPath), filePath);
  const normalized = (href.length === 0 ? basename(filePath) : href).split("\\").join("/");
  return normalized.replaceAll(" ", "%20");
}

function buildIndex(args: CliArgs, options: TocOptions, io: CliIo): string {
  const files = expandInputs(args.files, args.outputPath);
  const sources: IndexSource[] = files.map((filePath) => ({
    href: indexHref(args.outputPath, filePath),
    fallbackLabel: basename(filePath).replace(/\.md$/i, ""),
    markdown: readTextFile(io, filePath),
  }));
  return renderFolderIndex(sources, args.title, options);
}

function readOutput(io: CliIo, filePath: string): string | undefined {
  try {
    return io.readFile(filePath);
  } catch (error) {
    if (errorCode(error) === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

function writeLinksIndex(args: CliArgs, options: TocOptions, io: CliIo): number {
  const index = buildIndex(args, options, io);
  if (args.stdout) {
    io.writeStdout(index);
    return 0;
  }
  const outputPath = args.outputPath;
  if (outputPath === undefined) {
    throw new CliError("--links-only requires --output or --stdout");
  }
  const current = readOutput(io, outputPath);
  if (args.check) {
    const report = checkIndex(outputPath, current, index);
    if (args.format !== undefined) {
      io.writeStdout(formatCheckReport(report === undefined ? [] : [report], args.format));
      return report === undefined ? 0 : 1;
    }
    if (report !== undefined) {
      io.writeStderr(`${outputPath}: index is out of date\n`);
      return 1;
    }
    return 0;
  }
  if (args.dryRun) {
    io.writeStdout(unifiedDiff(outputPath, current ?? "", index));
    return 0;
  }
  if (current !== index) {
    try {
      io.writeFile(outputPath, index);
    } catch (error) {
      if (error instanceof CliError || error instanceof TocError) {
        throw error;
      }
      const code = errorCode(error);
      if (code === "ENOENT") {
        throw new CliError(`cannot create output file: ${outputPath}`);
      }
      if (code === "EISDIR") {
        throw new CliError(`output file is a directory: ${outputPath}`);
      }
      if (code === "EACCES" || code === "EPERM") {
        throw new CliError(`permission denied writing output file: ${outputPath}`);
      }
      const detail = error instanceof Error ? error.message : String(error);
      throw new CliError(`cannot write output file ${outputPath}: ${detail}`);
    }
    io.writeStdout(`updated ${outputPath}\n`);
  }
  return 0;
}

function lintInputs(paths: readonly string[]): string[] {
  const files: string[] = [];
  for (const filePath of paths) {
    if (isDirectory(filePath)) {
      files.push(...listMarkdown(filePath));
    } else {
      files.push(filePath);
    }
  }
  return files;
}

function lintFiles(args: CliArgs, options: TocOptions, io: CliIo): number {
  const sources: LintSource[] = lintInputs(args.files).map((filePath) => ({
    file: filePath,
    markdown: readTextFile(io, filePath),
  }));
  const issues = lintDocuments(sources, options);
  if (args.json) {
    io.writeStdout(formatLintJson(issues));
  } else {
    for (const issue of issues) {
      io.writeStderr(`${issue.file}:${issue.line}: ${issue.message}\n`);
    }
  }
  return issues.length === 0 ? 0 : 1;
}

function reportCheck(args: CliArgs, options: TocOptions, io: CliIo): number {
  const format = args.format;
  if (format === undefined) {
    throw new CliError("--format requires --check");
  }
  const reports: CheckReport[] = [];
  for (const filePath of args.files) {
    const report = checkMarkdown(filePath, readTextFile(io, filePath), options);
    if (report !== undefined) {
      reports.push(report);
    }
  }
  io.writeStdout(formatCheckReport(reports, format));
  return reports.length === 0 ? 0 : 1;
}

function fixSkippedFiles(args: CliArgs, options: TocOptions, io: CliIo): number {
  let output = "";
  for (const filePath of args.files) {
    const before = readTextFile(io, filePath);
    const after = fixSkippedHeadings(before, options);
    if (args.dryRun) {
      output += unifiedDiff(filePath, before, after);
      continue;
    }
    if (after !== before) {
      io.writeFile(filePath, after);
      io.writeStdout(`updated ${filePath}\n`);
    }
  }
  if (args.dryRun) {
    io.writeStdout(output);
  }
  return 0;
}

function stripFiles(args: CliArgs, options: TocOptions, io: CliIo): number {
  if (args.stdout) {
    const parts: string[] = [];
    for (const filePath of args.files) {
      parts.push(stripMarkdown(readTextFile(io, filePath), options).markdown);
    }
    io.writeStdout(parts.join(""));
    return 0;
  }
  if (args.dryRun) {
    let output = "";
    for (const filePath of args.files) {
      const before = readTextFile(io, filePath);
      const after = stripMarkdown(before, options).markdown;
      output += unifiedDiff(filePath, before, after);
    }
    io.writeStdout(output);
    return 0;
  }
  let present = false;
  for (const filePath of args.files) {
    const before = readTextFile(io, filePath);
    const stripped = stripMarkdown(before, options);
    if (!stripped.changed) {
      continue;
    }
    present = true;
    if (args.check) {
      io.writeStderr(`${filePath}: table of contents is present\n`);
      continue;
    }
    io.writeFile(filePath, stripped.markdown);
    io.writeStdout(`updated ${filePath}\n`);
  }
  return args.check && present ? 1 : 0;
}

function checkLinkFiles(args: CliArgs, options: TocOptions, io: CliIo): number {
  let found = false;
  for (const filePath of lintInputs(args.files)) {
    const fixed = fixHeadingLinks(readTextFile(io, filePath), options);
    for (const fix of fixed.fixes) {
      found = true;
      io.writeStderr(`${filePath}:${fix.line}: #${fix.from} -> #${fix.to}\n`);
    }
  }
  return found ? 1 : 0;
}

function fixLinkFiles(args: CliArgs, options: TocOptions, io: CliIo): number {
  for (const filePath of args.files) {
    const before = readTextFile(io, filePath);
    const fixed = fixHeadingLinks(before, options);
    for (const fix of fixed.fixes) {
      io.writeStdout(`${filePath}:${fix.line}: #${fix.from} -> #${fix.to}\n`);
    }
    if (fixed.markdown !== before) {
      io.writeFile(filePath, fixed.markdown);
    }
  }
  return 0;
}

function readStandardInput(io: CliIo): string {
  const read = io.readStdin;
  if (read === undefined) {
    throw new CliError("cannot read standard input");
  }
  try {
    const text = read();
    if (text.includes("\0")) {
      throw new CliError("binary standard input");
    }
    return text;
  } catch (error) {
    if (error instanceof CliError || error instanceof TocError) {
      throw error;
    }
    const code = errorCode(error);
    if (code === "EACCES" || code === "EPERM") {
      throw new CliError("unreadable standard input (permission denied)");
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`cannot read standard input: ${detail}`);
  }
}

function runStdin(args: CliArgs, options: TocOptions, io: CliIo): number {
  const before = readStandardInput(io);
  if (args.strip) {
    const stripped = stripMarkdown(before, options);
    if (args.dryRun) {
      io.writeStdout(unifiedDiff("stdin", before, stripped.markdown));
      return 0;
    }
    if (args.check) {
      if (stripped.changed) {
        io.writeStderr("standard input: table of contents is present\n");
        return 1;
      }
      return 0;
    }
    io.writeStdout(stripped.markdown);
    return 0;
  }
  if (args.checkLinks) {
    const fixes = fixHeadingLinks(before, options).fixes;
    for (const fix of fixes) {
      io.writeStderr(`stdin:${fix.line}: #${fix.from} -> #${fix.to}\n`);
    }
    return fixes.length === 0 ? 0 : 1;
  }
  if (args.lint) {
    const issues = lintDocuments([{ file: "stdin", markdown: before }], options);
    if (args.json) {
      io.writeStdout(formatLintJson(issues));
    } else {
      for (const issue of issues) {
        io.writeStderr(`${issue.file}:${issue.line}: ${issue.message}\n`);
      }
    }
    return issues.length === 0 ? 0 : 1;
  }
  if (args.fix) {
    const after = fixSkippedHeadings(before, options);
    io.writeStdout(args.dryRun ? unifiedDiff("stdin", before, after) : after);
    return 0;
  }
  const updated = updateMarkdown(before, options);
  if (args.dryRun) {
    io.writeStdout(unifiedDiff("stdin", before, updated.markdown));
    return 0;
  }
  if (args.check && args.format !== undefined) {
    const report = checkMarkdown("stdin", before, options);
    io.writeStdout(formatCheckReport(report === undefined ? [] : [report], args.format));
    return report === undefined ? 0 : 1;
  }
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

function readTextFile(io: CliIo, filePath: string): string {
  try {
    const text = io.readFile(filePath);
    if (text.includes("\0")) {
      throw new CliError(`binary input file: ${filePath}`);
    }
    return text;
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
    if (code === "EACCES" || code === "EPERM") {
      throw new CliError(`unreadable input file: ${filePath} (permission denied)`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`cannot read input file ${filePath}: ${detail}`);
  }
}

export function main(argv: readonly string[], io: CliIo = defaultIo): number {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      io.writeStdout(HELP_TEXT);
      return 0;
    }
    if (args.version) {
      io.writeStdout(`r12-markdown-toc ${VERSION}\n`);
      return 0;
    }
    if (args.files.length === 0 && !args.stdin) {
      io.writeStderr("r12-markdown-toc: no input files\n");
      io.writeStderr('Pass a file or --stdin. Try "r12-markdown-toc --help" for usage.\n');
      return 1;
    }
    const options = optionsFromArgs(args);
    if (args.stdin) {
      return runStdin(args, options, io);
    }
    if (args.lint) {
      return lintFiles(args, options, io);
    }
    if (args.fix) {
      return fixSkippedFiles(args, options, io);
    }
    if (args.fixLinks) {
      return fixLinkFiles(args, options, io);
    }
    if (args.checkLinks) {
      return checkLinkFiles(args, options, io);
    }
    if (args.strip) {
      return stripFiles(args, options, io);
    }
    if (args.linksOnly) {
      return writeLinksIndex(args, options, io);
    }
    if (args.dryRun) {
      let output = "";
      for (const filePath of args.files) {
        const before = readTextFile(io, filePath);
        const after = updateMarkdown(before, options).markdown;
        output += unifiedDiff(filePath, before, after);
      }
      io.writeStdout(output);
      return 0;
    }
    if (args.check && args.format !== undefined) {
      return reportCheck(args, options, io);
    }
    if (args.stdout) {
      const parts: string[] = [];
      for (const filePath of args.files) {
        parts.push(updateMarkdown(readTextFile(io, filePath), options).markdown);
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
        io.writeFile(filePath, updated.markdown);
        io.writeStdout(`updated ${filePath}\n`);
      }
    }
    return stale ? 1 : 0;
  } catch (error) {
    if (error instanceof CliError || error instanceof TocError) {
      io.writeStderr(`r12-markdown-toc: ${error.message}\n`);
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

#!/usr/bin/env node

import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  appendSummary,
  countFrequencyReport,
  formatFrequencies,
  formatFrequenciesCsv,
  formatFrequenciesJson,
  formatSummary,
  parseStopwordList,
  type FrequencySort,
  type WordFrequency,
} from "./words.ts";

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

export const DEFAULT_MAX_FILES = 100;

export const OUTPUT_FORMATS = ["text", "json", "csv"] as const;

export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export const HELP_TEXT = `Usage: wordfreq [options] [file...]

Count words in UTF-8 text and print their frequencies.
Pass files, --stdin, or both.

Options:
  --top <N>              Print at most N rows after sorting
  --phrases <N>          Count consecutive N-word phrases (default: 1)
  --sort <name>          Order: count (default) or alpha
  --min-length <N>       Skip words with fewer than N characters
  --ignore-case          Fold uppercase and lowercase together
  --stopwords <file>     Exclude words listed in <file>
  --exclude-file <file>  Exclude more words from <file> (repeatable)
  --format <name>        Output format: text, json, or csv (default: text)
  --json                 Same as --format json
  --output <file>        Write the result to <file> instead of standard output
  --force                Replace an existing --output file
  --stdin                Read UTF-8 text from standard input
  --max-files <N>        Refuse more than N input files (default: 100)
  --summary              Print totals after the frequency table
  --version              Print the version and exit
  -h, --help             Show this help

A word is a sequence of letters. Apostrophes inside a word are kept,
so "don't" stays one word, while other punctuation separates words.
Straight, curly, and modifier apostrophes count as the same character.
Spellings that differ only by composition, such as "é" and "e" plus a
combining accent, are counted together. With --ignore-case, Greek
final sigma matches sigma.

--stopwords and --exclude-file use the same kind of list. Blank lines
are ignored, and "#" starts a comment that runs to the end of the line.
Repeated --exclude-file options are combined. The last --stopwords
value is the one that is used. Every listed word is dropped.

--phrases N counts each run of N consecutive words as one row. N is a
positive integer. The default, 1, counts single words. A phrase is
kept only when every word passes the other filters. A stopword or a
word that is too short breaks the run, and phrases do not cross files
or the boundary between a file and standard input. Words in a phrase
are joined with a space.

--min-length counts characters, including apostrophes. A combining
mark stays with its letter. The default format is text: each result
line is "<word><TAB><count>". --format json (or --json) prints the
same rows as a JSON array of {"word","count"} objects. --format csv
prints a "word,count" header and one row per word; fields that contain
a comma, quote, or line break are quoted. When --json and --format
are both set, the last one wins. The default --sort count puts higher
counts first. --sort alpha orders by the word. Equal counts are
ordered by UTF-16 code units, so uppercase letters come before
lowercase. --top keeps the first N rows after sorting.

--output writes that result to a file and leaves standard output empty.
If the file already exists, wordfreq stops unless --force is given.
--version and --help still print to standard output.

--max-files limits how many named input files are accepted. Standard
input is not included in that count. The default limit is 100. A file
that cannot be read is reported as unreadable. A file or standard
input that contains a null byte is reported as binary and is not
counted.

--summary prints total words, unique words, and files read after the
table. Totals include every counted word or phrase, including rows
hidden by --top. With --phrases N, each phrase counts as one word.
Standard input counts as one file when --stdin is used. The summary
is plain text after a text, JSON, or CSV table.

Examples:
  wordfreq chapter.txt
  wordfreq --ignore-case --top 10 --stopwords stopwords.txt chapter.txt notes.txt
  wordfreq --format csv --exclude-file exclude.txt --min-length 4 chapter.txt
  printf 'dog dog cat\n' | wordfreq --stdin --sort alpha
  printf 'the cat sat on the mat\n' | wordfreq --stdin --phrases 2 --stopwords stopwords.txt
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
  ignoreCase: boolean;
  stdin: boolean;
  format: OutputFormat;
  sort: FrequencySort;
  phrases: number;
  force: boolean;
  summary: boolean;
  maxFiles: number;
  outputPath?: string;
  top?: number;
  minLength?: number;
  stopwordsPath?: string;
  excludeFiles: string[];
  files: string[];
}

export interface CliIo {
  readFile(filePath: string): string;
  readStdin(): string;
  writeStdout(text: string): void;
  writeStderr(text: string): void;
  writeFile(filePath: string, text: string, force: boolean): void;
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
  writeFile(filePath: string, text: string, force: boolean): void {
    writeFileSync(filePath, text, { encoding: "utf8", flag: force ? "w" : "wx" });
  },
};

function baseArgs(): CliArgs {
  return {
    help: false,
    version: false,
    ignoreCase: false,
    stdin: false,
    format: "text",
    sort: "count",
    phrases: 1,
    force: false,
    summary: false,
    maxFiles: DEFAULT_MAX_FILES,
    excludeFiles: [],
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

function parseNonNegativeInteger(flag: string, value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new CliError(`${flag} expects a non-negative integer, got ${value}`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new CliError(`${flag} expects a non-negative integer, got ${value}`);
  }
  return parsed;
}

function readOptionValue(
  flag: string,
  arg: string,
  argv: readonly string[],
  index: number,
): string {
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

function parseFormat(value: string): OutputFormat {
  if (value === "text" || value === "json" || value === "csv") {
    return value;
  }
  throw new CliError(`--format expects text, json, or csv, got ${value}`);
}

function parseSort(value: string): FrequencySort {
  if (value === "alpha" || value === "count") {
    return value;
  }
  throw new CliError(`--sort expects alpha or count, got ${value}`);
}

function parsePhraseSize(value: string): number {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) {
    throw new CliError(`--phrases expects a positive integer, got ${value}`);
  }
  return Number(value);
}

function renderFrequencies(rows: readonly WordFrequency[], format: OutputFormat): string {
  if (format === "json") {
    return formatFrequenciesJson(rows);
  }
  if (format === "csv") {
    return formatFrequenciesCsv(rows);
  }
  return formatFrequencies(rows);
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
    if (arg === "--ignore-case") {
      args.ignoreCase = true;
      continue;
    }
    if (arg.startsWith("--ignore-case=")) {
      throw new CliError("--ignore-case does not take a value");
    }
    if (arg === "--json") {
      args.format = "json";
      continue;
    }
    if (arg.startsWith("--json=")) {
      throw new CliError("--json does not take a value");
    }
    if (arg.startsWith("--version=")) {
      throw new CliError("--version does not take a value");
    }
    if (arg === "--stdin") {
      args.stdin = true;
      continue;
    }
    if (arg.startsWith("--stdin=")) {
      throw new CliError("--stdin does not take a value");
    }
    if (arg === "--sort" || arg.startsWith("--sort=")) {
      const value = readOptionValue("--sort", arg, argv, index);
      if (arg === "--sort") {
        index += 1;
      }
      args.sort = parseSort(value);
      continue;
    }
    if (arg === "--format" || arg.startsWith("--format=")) {
      const value = readOptionValue("--format", arg, argv, index);
      if (arg === "--format") {
        index += 1;
      }
      args.format = parseFormat(value);
      continue;
    }
    if (arg === "--output" || arg.startsWith("--output=")) {
      const value = readOptionValue("--output", arg, argv, index);
      if (arg === "--output") {
        index += 1;
      }
      args.outputPath = value;
      continue;
    }
    if (arg === "--force") {
      args.force = true;
      continue;
    }
    if (arg === "--summary") {
      args.summary = true;
      continue;
    }
    if (arg.startsWith("--summary=")) {
      throw new CliError("--summary does not take a value");
    }
    if (arg === "--max-files" || arg.startsWith("--max-files=")) {
      const value = readOptionValue("--max-files", arg, argv, index);
      if (arg === "--max-files") {
        index += 1;
      }
      args.maxFiles = parseNonNegativeInteger("--max-files", value);
      continue;
    }
    if (arg.startsWith("--force=")) {
      throw new CliError("--force does not take a value");
    }
    if (arg === "--phrases" || arg.startsWith("--phrases=")) {
      const value = readOptionValue("--phrases", arg, argv, index);
      if (arg === "--phrases") {
        index += 1;
      }
      args.phrases = parsePhraseSize(value);
      continue;
    }
    if (arg === "--top" || arg.startsWith("--top=")) {
      const value = readOptionValue("--top", arg, argv, index);
      if (arg === "--top") {
        index += 1;
      }
      args.top = parseNonNegativeInteger("--top", value);
      continue;
    }
    if (arg === "--min-length" || arg.startsWith("--min-length=")) {
      const value = readOptionValue("--min-length", arg, argv, index);
      if (arg === "--min-length") {
        index += 1;
      }
      args.minLength = parseNonNegativeInteger("--min-length", value);
      continue;
    }
    if (arg === "--stopwords" || arg.startsWith("--stopwords=")) {
      const value = readOptionValue("--stopwords", arg, argv, index);
      if (arg === "--stopwords") {
        index += 1;
      }
      args.stopwordsPath = value;
      continue;
    }
    if (arg === "--exclude-file" || arg.startsWith("--exclude-file=")) {
      const value = readOptionValue("--exclude-file", arg, argv, index);
      if (arg === "--exclude-file") {
        index += 1;
      }
      args.excludeFiles.push(value);
      continue;
    }
    if (arg.startsWith("-")) {
      throw new CliError(`unknown option: ${arg}`);
    }
    args.files.push(arg);
  }
  return args;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const { code } = error;
  return typeof code === "string" ? code : undefined;
}

type FileRole = "input file" | "stopword file" | "exclude file";

function writeOutput(io: CliIo, filePath: string, text: string, force: boolean): void {
  try {
    io.writeFile(filePath, text, force);
  } catch (error) {
    if (error instanceof CliError) {
      throw error;
    }
    const code = errorCode(error);
    if (code === "EEXIST") {
      throw new CliError(`output file exists: ${filePath} (pass --force to replace it)`);
    }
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

function readInput(io: CliIo, filePath: string, role: FileRole): string {
  try {
    return io.readFile(filePath);
  } catch (error) {
    if (error instanceof CliError) {
      throw error;
    }
    const code = errorCode(error);
    if (code === "ENOENT") {
      throw new CliError(`${role} not found: ${filePath}`);
    }
    if (code === "EISDIR") {
      throw new CliError(`${role} is a directory: ${filePath}`);
    }
    if (code === "EACCES" || code === "EPERM" || code === "EIO") {
      throw new CliError(`unreadable ${role}: ${filePath} (${unreadableReason(code)})`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`cannot read ${role} ${filePath}: ${detail}`);
  }
}

function unreadableReason(code: "EACCES" | "EPERM" | "EIO"): string {
  return code === "EIO" ? "input/output error" : "permission denied";
}

function assertText(text: string, label: string): void {
  if (text.includes("\0")) {
    throw new CliError(`binary ${label}`);
  }
}

function readText(io: CliIo, filePath: string, role: FileRole): string {
  const text = readInput(io, filePath, role);
  assertText(text, `${role}: ${filePath}`);
  return text;
}

function readStandardInput(io: CliIo): string {
  try {
    const text = io.readStdin();
    assertText(text, "standard input");
    return text;
  } catch (error) {
    if (error instanceof CliError) {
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

export function main(argv: readonly string[], io: CliIo = defaultIo): number {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      io.writeStdout(HELP_TEXT);
      return 0;
    }
    if (args.version) {
      io.writeStdout(`wordfreq ${VERSION}\n`);
      return 0;
    }
    if (args.files.length === 0 && !args.stdin) {
      io.writeStderr("wordfreq: no input files\n");
      io.writeStderr('Pass a file or --stdin. Try "wordfreq --help" for usage.\n');
      return 1;
    }
    if (args.files.length > args.maxFiles) {
      throw new CliError(
        `too many input files: got ${args.files.length}, limit is ${args.maxFiles} (raise it with --max-files)`,
      );
    }

    const stopwords =
      args.stopwordsPath === undefined
        ? []
        : parseStopwordList(readText(io, args.stopwordsPath, "stopword file"));
    const excluded = [...stopwords];
    for (const filePath of args.excludeFiles) {
      excluded.push(...parseStopwordList(readText(io, filePath, "exclude file")));
    }
    const texts = args.files.map((filePath) => readText(io, filePath, "input file"));
    if (args.stdin) {
      texts.push(readStandardInput(io));
    }
    const report = countFrequencyReport(texts, {
      ignoreCase: args.ignoreCase,
      stopwords: excluded,
      top: args.top,
      minLength: args.minLength,
      sort: args.sort,
      phrases: args.phrases,
    });
    let rendered = renderFrequencies(report.rows, args.format);
    if (args.summary) {
      rendered = appendSummary(
        rendered,
        formatSummary({
          totalWords: report.totalWords,
          uniqueWords: report.uniqueWords,
          filesRead: args.files.length + (args.stdin ? 1 : 0),
        }),
      );
    }
    if (args.outputPath === undefined) {
      io.writeStdout(rendered);
    } else {
      writeOutput(io, args.outputPath, rendered, args.force);
    }
    return 0;
  } catch (error) {
    if (error instanceof CliError) {
      io.writeStderr(`wordfreq: ${error.message}\n`);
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

#!/usr/bin/env node

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { countBytes, countText, sumCounts } from "./count.ts";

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

const STDIN_LABEL = "-";
const TOTAL_LABEL = "total";

const VALUELESS_FLAGS = new Set([
  "--help",
  "--version",
  "--json",
  "--stdin",
  "--lines",
  "--words",
  "--chars",
  "--bytes",
  "--no-total",
]);

export const HELP_TEXT = `Usage: wu-wc [options] [file...]

Count lines, words, and characters in UTF-8 text.
Pass files, "-", --stdin, or a mix of those.

Options:
  -l, --lines     Print the line count
  -w, --words     Print the word count
  -m, --chars     Print the character count
  -c, --bytes     Print the UTF-8 byte count
  --no-total      Omit the total row
  --json          Print JSON instead of a text table
  --stdin         Read UTF-8 text from standard input
  --version       Print the version and exit
  -h, --help      Show this help

With no count flags, the text table has lines, then words, then
characters. -l, -w, -m, and -c select columns, still in that order:
lines, words, characters, then bytes. -lwm selects the first three.
--json always prints lines, words, characters, and bytes for each
input. Those flags do not change the JSON shape.

Lines are newline characters. A last line with no newline is not
counted. Words are runs of characters that are not Unicode whitespace,
so punctuation stays inside a word and "don't" is one word. Characters
are Unicode code points: one emoji is one character, and a letter plus
a combining mark is two. Bytes are the UTF-8 length, so one emoji is
four bytes.

Each input is counted separately. Words do not cross files or standard
input. Standard input is labeled "-". A final row labeled "total" is
printed when there is more than one input. --no-total omits that row.
After "--", every remaining argument is a file path, including "-" and
option names.

Examples:
  wu-wc notes.txt
  wu-wc -l chapter.txt
  wu-wc --json a.txt b.txt
  printf 'one two\\n' | wu-wc --stdin
`;

export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}

export interface CountRow {
  file: string;
  lines: number;
  words: number;
  chars: number;
  bytes: number;
}

export type InputSource = { kind: "file"; path: string } | { kind: "stdin" };

export interface CliArgs {
  help: boolean;
  version: boolean;
  json: boolean;
  lines: boolean;
  words: boolean;
  chars: boolean;
  bytes: boolean;
  noTotal: boolean;
  inputs: InputSource[];
}

export interface CliIo {
  readFile(filePath: string): string;
  readStdin(): string;
  writeStdout(text: string): void;
  writeStderr(text: string): void;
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
};

function baseArgs(): CliArgs {
  return {
    help: false,
    version: false,
    json: false,
    lines: false,
    words: false,
    chars: false,
    bytes: false,
    noTotal: false,
    inputs: [],
  };
}

function isShortCluster(arg: string): boolean {
  return /^-[A-Za-z]+$/.test(arg);
}

function hasHelpFlag(argv: readonly string[]): boolean {
  for (const arg of argv) {
    if (arg === "--") {
      return false;
    }
    if (arg === "--help" || arg === "-h" || (isShortCluster(arg) && arg.includes("h"))) {
      return true;
    }
  }
  return false;
}

function hasVersionFlag(argv: readonly string[]): boolean {
  for (const arg of argv) {
    if (arg === "--") {
      return false;
    }
    if (arg === "--version") {
      return true;
    }
  }
  return false;
}

function addStdin(args: CliArgs): void {
  if (args.inputs.some((input) => input.kind === "stdin")) {
    throw new CliError("standard input given more than once");
  }
  args.inputs.push({ kind: "stdin" });
}

function applyShortCluster(cluster: string, args: CliArgs): void {
  for (const flag of cluster.slice(1)) {
    switch (flag) {
      case "l":
        args.lines = true;
        break;
      case "w":
        args.words = true;
        break;
      case "m":
        args.chars = true;
        break;
      case "c":
        args.bytes = true;
        break;
      case "h":
        args.help = true;
        break;
      default:
        throw new CliError(`unknown option: -${flag}`);
    }
  }
}

function flagName(arg: string): string {
  const equals = arg.indexOf("=");
  return equals === -1 ? arg : arg.slice(0, equals);
}

export function parseArgs(argv: readonly string[]): CliArgs {
  if (hasHelpFlag(argv)) {
    return { ...baseArgs(), help: true };
  }
  if (hasVersionFlag(argv)) {
    return { ...baseArgs(), version: true };
  }

  const args = baseArgs();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) {
      continue;
    }
    if (arg === "--") {
      for (const filePath of argv.slice(index + 1)) {
        args.inputs.push({ kind: "file", path: filePath });
      }
      break;
    }
    if (arg === "-") {
      addStdin(args);
      continue;
    }
    if (arg === "--json") {
      args.json = true;
      continue;
    }
    if (arg === "--stdin") {
      addStdin(args);
      continue;
    }
    if (arg === "--lines") {
      args.lines = true;
      continue;
    }
    if (arg === "--words") {
      args.words = true;
      continue;
    }
    if (arg === "--chars") {
      args.chars = true;
      continue;
    }
    if (arg === "--bytes") {
      args.bytes = true;
      continue;
    }
    if (arg === "--no-total") {
      args.noTotal = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const name = flagName(arg);
      if (VALUELESS_FLAGS.has(name)) {
        throw new CliError(`${name} does not take a value`);
      }
      throw new CliError(`unknown option: ${arg}`);
    }
    if (isShortCluster(arg)) {
      applyShortCluster(arg, args);
      continue;
    }
    if (arg.startsWith("-")) {
      throw new CliError(`unknown option: ${arg}`);
    }
    args.inputs.push({ kind: "file", path: arg });
  }
  return args;
}

type CountField = "lines" | "words" | "chars" | "bytes";

function selectedFields(args: Pick<CliArgs, "lines" | "words" | "chars" | "bytes">): CountField[] {
  const fields: CountField[] = [];
  if (args.lines) {
    fields.push("lines");
  }
  if (args.words) {
    fields.push("words");
  }
  if (args.chars) {
    fields.push("chars");
  }
  if (args.bytes) {
    fields.push("bytes");
  }
  if (fields.length === 0) {
    return ["lines", "words", "chars"];
  }
  return fields;
}

function formatText(rows: readonly CountRow[], fields: readonly CountField[]): string {
  return rows
    .map((row) => {
      const columns = fields.map((field) => String(row[field]));
      columns.push(row.file);
      return `${columns.join("\t")}\n`;
    })
    .join("");
}

function formatJson(rows: readonly CountRow[]): string {
  const records = rows.map((row) => ({
    file: row.file,
    lines: row.lines,
    words: row.words,
    chars: row.chars,
    bytes: row.bytes,
  }));
  return `${JSON.stringify(records, null, 2)}\n`;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const { code } = error;
  return typeof code === "string" ? code : undefined;
}

function readInput(io: CliIo, filePath: string): string {
  try {
    return io.readFile(filePath);
  } catch (error) {
    if (error instanceof CliError) {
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
    if (code === "EIO") {
      throw new CliError(`unreadable input file: ${filePath} (input/output error)`);
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`cannot read input file ${filePath}: ${detail}`);
  }
}

function readStandardInput(io: CliIo): string {
  try {
    return io.readStdin();
  } catch (error) {
    if (error instanceof CliError) {
      throw error;
    }
    const code = errorCode(error);
    if (code === "EACCES" || code === "EPERM") {
      throw new CliError("unreadable standard input (permission denied)");
    }
    if (code === "EIO") {
      throw new CliError("unreadable standard input (input/output error)");
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`cannot read standard input: ${detail}`);
  }
}

function rowFor(file: string, text: string): CountRow {
  const counts = countText(text);
  return {
    file,
    lines: counts.lines,
    words: counts.words,
    chars: counts.chars,
    bytes: countBytes(text),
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
      io.writeStdout(`wu-wc ${VERSION}\n`);
      return 0;
    }
    if (args.inputs.length === 0) {
      io.writeStderr("wu-wc: no input files\n");
      io.writeStderr('Pass a file, "-", or --stdin. Try "wu-wc --help" for usage.\n');
      return 1;
    }

    const rows: CountRow[] = [];
    for (const input of args.inputs) {
      if (input.kind === "stdin") {
        rows.push(rowFor(STDIN_LABEL, readStandardInput(io)));
      } else {
        rows.push(rowFor(input.path, readInput(io, input.path)));
      }
    }
    if (rows.length > 1 && !args.noTotal) {
      const total = sumCounts(rows);
      let bytes = 0;
      for (const row of rows) {
        bytes += row.bytes;
      }
      rows.push({
        file: TOTAL_LABEL,
        lines: total.lines,
        words: total.words,
        chars: total.chars,
        bytes,
      });
    }
    io.writeStdout(args.json ? formatJson(rows) : formatText(rows, selectedFields(args)));
    return 0;
  } catch (error) {
    if (error instanceof CliError) {
      io.writeStderr(`wu-wc: ${error.message}\n`);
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

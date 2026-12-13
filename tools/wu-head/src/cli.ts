import { readFile } from "node:fs/promises";
import { selectLines } from "./lines.ts";

const USAGE = `Usage: wu-head [-n <count>] [-N] [-v] [--tail] [file]

Print the first <count> lines of a file (default 10).
--tail prints the last <count> lines instead.
-N prefixes each printed line with its original line number.
-v prints a header naming the file before those lines.
Omit the file, or pass -, to read standard input.

Options:
  -n, --lines <count>   How many lines to print (0 or more)
  -N, --number          Prefix each line with its 1-based line number
  -v, --verbose         Print a "==> name <==" header before the lines
  --tail                Print the last lines instead of the first
  -h, --help            Show this help`;

export interface RunOptions {
  out?: (line: string) => void;
  err?: (line: string) => void;
  /** Stdin contents when no file is given, or the file is `-`. */
  input?: string;
}

interface ParsedArgs {
  count: number;
  tail: boolean;
  number: boolean;
  verbose: boolean;
  file?: string;
}

export async function run(argv: string[], opts: RunOptions = {}): Promise<number> {
  const out = opts.out ?? console.log;
  const err = opts.err ?? console.error;

  if (argv.includes("-h") || argv.includes("--help")) {
    out(USAGE);
    return 0;
  }

  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    err(`${parsed.message}\n\n${USAGE}`);
    return 1;
  }

  let text: string;
  try {
    text = await readSource(parsed.file, opts.input);
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return 1;
  }

  if (parsed.verbose) out(`==> ${sourceLabel(parsed.file)} <==`);
  for (const line of selectLines(text, parsed.count, parsed.tail)) {
    out(parsed.number ? `${line.number}\t${line.text}` : line.text);
  }
  return 0;
}

function sourceLabel(file: string | undefined): string {
  return file === undefined || file === "-" ? "standard input" : file;
}

function parseArgs(argv: string[]): { ok: true } & ParsedArgs | { ok: false; message: string } {
  let count = 10;
  let tail = false;
  let number = false;
  let verbose = false;
  let file: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--tail") {
      tail = true;
      continue;
    }
    if (arg === "--number" || arg === "-N") {
      number = true;
      continue;
    }
    if (arg === "--verbose" || arg === "-v") {
      verbose = true;
      continue;
    }

    const countFlag = takeCount(arg, argv[i + 1]);
    if (countFlag.kind === "invalid") return { ok: false, message: countFlag.message };
    if (countFlag.kind === "value") {
      count = countFlag.count;
      if (countFlag.consumedNext) i++;
      continue;
    }

    if (arg === "-") {
      if (file !== undefined) return { ok: false, message: `unexpected argument: ${arg}` };
      file = "-";
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, message: `unknown option: ${arg}` };
    if (file !== undefined) return { ok: false, message: `unexpected argument: ${arg}` };
    file = arg;
  }

  return { ok: true, count, tail, number, verbose, file };
}

type CountFlag =
  | { kind: "no" }
  | { kind: "value"; count: number; consumedNext: boolean }
  | { kind: "invalid"; message: string };

function takeCount(arg: string, next: string | undefined): CountFlag {
  if (arg === "-n" || arg === "--lines") {
    if (next === undefined) return { kind: "invalid", message: `${arg}: missing count` };
    const count = parseCount(next);
    if (count === undefined) return { kind: "invalid", message: `${arg}: invalid count ${next}` };
    return { kind: "value", count, consumedNext: true };
  }
  if (arg.startsWith("--lines=")) {
    const value = arg.slice("--lines=".length);
    const count = parseCount(value);
    if (count === undefined) return { kind: "invalid", message: `--lines: invalid count ${value}` };
    return { kind: "value", count, consumedNext: false };
  }
  if (arg.startsWith("-n") && arg.length > 2) {
    const value = arg.slice(2);
    const count = parseCount(value);
    if (count === undefined) return { kind: "invalid", message: `-n: invalid count ${value}` };
    return { kind: "value", count, consumedNext: false };
  }
  return { kind: "no" };
}

function parseCount(value: string): number | undefined {
  if (!/^\d+$/.test(value)) return undefined;
  const count = Number(value);
  return Number.isSafeInteger(count) ? count : undefined;
}

async function readSource(file: string | undefined, input: string | undefined): Promise<string> {
  if (file === undefined || file === "-") {
    if (input !== undefined) return input;
    return readStdin();
  }
  return readFile(file, "utf8");
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {});
}

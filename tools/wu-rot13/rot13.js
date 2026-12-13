#!/usr/bin/env node

import { appendFileSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";

const VERSION = "1.0.0";

const HELP = `Usage: rot13.js [options] [text...]

Rotate ASCII letters by a Caesar shift. The default shift is 13 (ROT13).
Digits stay put unless --digits is set. Every other character is copied
unchanged. A shift of 13 is its own inverse for letters; --decode applies
the opposite letter shift, and the opposite digit shift when --digits is set.

Text arguments are joined with spaces and printed with a trailing newline,
unless --no-newline is set. If no text is given, stdin is read and written
without an added newline. --file reads a UTF-8 file the same way and cannot
be combined with text. --output writes the result to a file instead of stdout.
--append adds to that file instead of replacing it. --group inserts a space
after every n letters and does not add one before existing whitespace.
--reverse reverses the transformed text and leaves a trailing newline in place.
--strip drops every character that is not a letter. With --digits, digits stay.

Options:
  -s, --shift <n>     Rotate by n letters (default 13). Any integer; modulo 26.
  -d, --decode        Apply the inverse of --shift.
  -D, --digits        Also rotate digits 0-9 by the shift modulo 10.
  -l, --lower         Lowercase the transformed text.
  -u, --upper         Uppercase the transformed text.
  -n, --no-newline    Do not add a trailing newline to text arguments.
  -f, --file <path>   Read input from a UTF-8 file.
  -o, --output <path> Write the transformed text to a UTF-8 file.
  -a, --append        Append to --output instead of replacing it.
  -g, --group <n>     Insert a space after every n letters.
  -r, --reverse       Reverse the transformed text.
  -x, --strip         Drop characters that are not letters.
  -h, --help          Print this help and exit.
  -V, --version       Print the version and exit.

Exit status 0 on success, 2 on bad arguments or an unreadable or unwritable file.
`;

export function caesar(text, shift) {
  const amount = ((Number(shift) % 26) + 26) % 26;
  if (!Number.isInteger(amount)) {
    throw new TypeError("shift must be an integer");
  }
  const input = String(text);
  if (amount === 0) return input;

  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      out += String.fromCharCode(((code - 65 + amount) % 26) + 65);
    } else if (code >= 97 && code <= 122) {
      out += String.fromCharCode(((code - 97 + amount) % 26) + 97);
    } else {
      out += input[i];
    }
  }
  return out;
}

export function rotateDigits(text, shift) {
  const amount = ((Number(shift) % 10) + 10) % 10;
  if (!Number.isInteger(amount)) {
    throw new TypeError("shift must be an integer");
  }
  const input = String(text);
  if (amount === 0) return input;

  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      out += String.fromCharCode(((code - 48 + amount) % 10) + 48);
    } else {
      out += input[i];
    }
  }
  return out;
}

function parseShift(value) {
  if (value === undefined) {
    throw new Error("shift requires an integer");
  }
  if (!/^[+-]?\d+$/.test(value)) {
    throw new Error("shift must be an integer");
  }
  const body = value[0] === "+" ? value.slice(1) : value;
  const raw = BigInt(body);
  let letters = raw % 26n;
  if (letters < 0n) letters += 26n;
  let numerals = raw % 10n;
  if (numerals < 0n) numerals += 10n;
  return { letters: Number(letters), numerals: Number(numerals) };
}

function parseGroup(value) {
  if (value === undefined || value === "") {
    throw new Error("group requires a positive integer");
  }
  if (!/^[+]?\d+$/.test(value)) {
    throw new Error("group must be a positive integer");
  }
  const body = value[0] === "+" ? value.slice(1) : value;
  const size = BigInt(body);
  if (size <= 0n || size > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("group must be a positive integer");
  }
  return Number(size);
}

export function groupLetters(text, size) {
  const width = Number(size);
  let out = "";
  let count = 0;
  let pendingSpace = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (pendingSpace && ch !== " " && ch !== "\n" && ch !== "\t" && ch !== "\r") {
      out += " ";
    }
    pendingSpace = false;
    out += ch;
    const code = ch.charCodeAt(0);
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      count += 1;
      if (count === width) {
        count = 0;
        pendingSpace = true;
      }
    }
  }
  return out;
}

export function reverseText(text) {
  let ending = "";
  let body = String(text);
  if (body.endsWith("\n")) {
    ending = "\n";
    body = body.slice(0, -1);
    if (body.endsWith("\r")) {
      ending = "\r\n";
      body = body.slice(0, -1);
    }
  }
  return Array.from(body).reverse().join("") + ending;
}

export function stripText(text, keepDigits) {
  let out = "";
  for (const ch of String(text)) {
    const code = ch.charCodeAt(0);
    const letter = (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
    const digit = keepDigits && code >= 48 && code <= 57;
    if (letter || digit) out += ch;
  }
  return out;
}

export function parseArgs(argv) {
  const args = argv.slice(2);
  let shift = 13;
  let numeralShift = 3;
  let digits = false;
  let decode = false;
  let lower = false;
  let upper = false;
  let noNewline = false;
  let file = null;
  let output = null;
  let append = false;
  let group = null;
  let reverse = false;
  let strip = false;
  let help = false;
  let version = false;
  const text = [];

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--") {
      text.push(...args.slice(i + 1));
      break;
    }
    if (arg === "-h" || arg === "--help") {
      help = true;
      continue;
    }
    if (arg === "-V" || arg === "--version") {
      version = true;
      continue;
    }
    if (arg === "-d" || arg === "--decode") {
      decode = true;
      continue;
    }
    if (arg === "-D" || arg === "--digits") {
      digits = true;
      continue;
    }
    if (arg === "-l" || arg === "--lower") {
      lower = true;
      continue;
    }
    if (arg === "-u" || arg === "--upper") {
      upper = true;
      continue;
    }
    if (arg === "-n" || arg === "--no-newline") {
      noNewline = true;
      continue;
    }
    if (arg === "-s" || arg === "--shift" || arg.startsWith("--shift=")) {
      const value = arg.startsWith("--shift=") ? arg.slice("--shift=".length) : args[++i];
      const parsed = parseShift(value);
      shift = parsed.letters;
      numeralShift = parsed.numerals;
      continue;
    }
    if (arg === "-f" || arg === "--file" || arg.startsWith("--file=")) {
      const value = arg.startsWith("--file=") ? arg.slice("--file=".length) : args[++i];
      if (value === undefined || value === "") {
        throw new Error("file requires a path");
      }
      file = value;
      continue;
    }
    if (arg === "-o" || arg === "--output" || arg.startsWith("--output=")) {
      const value = arg.startsWith("--output=") ? arg.slice("--output=".length) : args[++i];
      if (value === undefined || value === "") {
        throw new Error("output requires a path");
      }
      output = value;
      continue;
    }
    if (arg === "-a" || arg === "--append") {
      append = true;
      continue;
    }
    if (arg === "-g" || arg === "--group" || arg.startsWith("--group=")) {
      const value = arg.startsWith("--group=") ? arg.slice("--group=".length) : args[++i];
      group = parseGroup(value);
      continue;
    }
    if (arg === "-r" || arg === "--reverse") {
      reverse = true;
      continue;
    }
    if (arg === "-x" || arg === "--strip") {
      strip = true;
      continue;
    }
    if (arg.startsWith("-") && arg !== "-") {
      throw new Error(`unknown option: ${arg}`);
    }
    text.push(arg);
  }

  if (file !== null && text.length > 0) {
    throw new Error("pass text or --file, not both");
  }
  if (lower && upper && !help && !version) {
    throw new Error("pass --lower or --upper, not both");
  }
  if (append && output === null && !help && !version) {
    throw new Error("append requires --output");
  }

  return {
    help,
    version,
    shift,
    numeralShift,
    digits,
    decode,
    lower,
    upper,
    noNewline,
    file,
    output,
    append,
    group,
    reverse,
    strip,
    text,
  };
}

function readInputFile(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") {
      throw new Error(`no such file: ${path}`);
    }
    if (err && err.code === "EISDIR") {
      throw new Error(`not a file: ${path}`);
    }
    throw err;
  }
}

function writeOutputFile(path, contents, append) {
  try {
    const write = append ? appendFileSync : writeFileSync;
    write(path, contents, "utf8");
  } catch (err) {
    if (err && err.code === "EISDIR") {
      throw new Error(`not a file: ${path}`);
    }
    if (err && err.code === "ENOENT") {
      throw new Error(`cannot write: ${path}`);
    }
    throw err;
  }
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}

export async function run(argv, io = {}) {
  const writeOut = io.stdout ?? ((value) => process.stdout.write(value));
  const writeErr = io.stderr ?? ((value) => process.stderr.write(value));
  const readIn = io.readStdin ?? readStdin;
  const readFile = io.readFile ?? readInputFile;
  const writeFile = io.writeFile ?? writeOutputFile;

  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    writeErr(`rot13: ${err.message}\n`);
    return 2;
  }

  if (opts.help) {
    writeOut(HELP);
    return 0;
  }
  if (opts.version) {
    writeOut(`${VERSION}\n`);
    return 0;
  }

  const shift = opts.decode ? (26 - opts.shift) % 26 : opts.shift;
  const numeralShift = opts.decode ? (10 - opts.numeralShift) % 10 : opts.numeralShift;
  let input;
  let addNewline = false;
  try {
    if (opts.file !== null) {
      input = readFile(opts.file);
    } else if (opts.text.length > 0) {
      input = opts.text.join(" ");
      addNewline = !opts.noNewline;
    } else {
      input = await readIn();
    }
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    writeErr(`rot13: ${message}\n`);
    return 2;
  }

  let output = caesar(input, shift);
  if (opts.digits) output = rotateDigits(output, numeralShift);
  if (opts.lower) output = output.toLowerCase();
  if (opts.upper) output = output.toUpperCase();
  if (opts.strip) output = stripText(output, opts.digits);
  output += addNewline ? "\n" : "";
  if (opts.group !== null) output = groupLetters(output, opts.group);
  if (opts.reverse) output = reverseText(output);
  if (opts.output !== null) {
    try {
      writeFile(opts.output, output, opts.append);
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      writeErr(`rot13: ${message}\n`);
      return 2;
    }
    return 0;
  }
  writeOut(output);
  return 0;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  run(process.argv).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      const message = err && err.message ? err.message : String(err);
      process.stderr.write(`rot13: ${message}\n`);
      process.exitCode = 1;
    },
  );
}

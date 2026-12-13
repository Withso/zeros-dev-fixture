import { readFile } from "node:fs/promises";
import { formatGroups, formatGroupsJson, formatJson, formatTable } from "./format.ts";
import { analyzeCsv, groupCsv, selectColumns, type ColumnStats } from "./stats.ts";

const USAGE = `Usage: r12-csvstat [--json] [--columns <name,...>] [--group-by <column>] [-d <delim>] <file>

Print count, nulls, nums, sum, mean, q1, median, q3, stdev, min, max, range, distinct, len, mode, and freq for each column of a CSV file.
The first row is the header. Pass - to read standard input.

count is the number of nonempty cells. nulls is the number of empty or
whitespace-only cells. nums is how many nonempty cells are finite numbers.
distinct is how many different nonempty cell texts appear; surrounding
whitespace stays part of the text. len is the longest of those texts, in
characters, and is "-" when the column has no nonempty cells. Empty and
whitespace-only cells are ignored by every other statistic. sum, mean, q1,
median, q3, stdev, min, and max use only the finite numbers and print "-" when the
column has none. Median is the middle value, or the average of the two middle
values when the count is even. q1 and q3 are the medians of the lower and upper
halves. When the count is odd and greater than one, the middle value is left
out of both halves. A single number is both quartiles. sum is the total of those
numbers. stdev is the population standard deviation, so one number has deviation
0. Both are "-" when they are not finite. range is max minus min, and is "-"
when the column has no finite numbers or that difference is not finite. Other text
still counts toward count and distinct.
mode is the nonempty cell text that appears most often, and freq is how many
times it appears. A tie keeps the text that showed up first. Both are "-" when
the column has no nonempty cells.

--group-by repeats those statistics for each distinct value of a column, in the
order the values first appear. The group label is the cell text with surrounding
whitespace removed, so a whitespace-only cell shares the blank group. --columns
keeps only the named columns, in the order given. Repeat the option or separate
names with commas; surrounding whitespace is ignored and a repeated name is
reported once. --json prints the statistics as a JSON array. With --group-by,
each element is {"group", "columns"}. -d sets the field separator. The default
is a comma; pass \\t for a tab.

The header is required. Names must be unique and nonempty, and every row must
have the same number of columns. Quoted commas, doubled quotes, and embedded
newlines are supported. Blank lines are skipped.

Options:
  --json                 Print JSON instead of a table
  --columns <name,...>   Columns to report, in this order
  --group-by <column>    Statistics for each value of this column
  -d, --delimiter <c>    Field separator (default ,). Use \\t for a tab
  -h, --help             Show this help`;

export interface RunOptions {
  out?: (line: string) => void;
  err?: (line: string) => void;
  /** Stdin contents when the file is `-`. */
  input?: string;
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
    err(`r12-csvstat: ${parsed.message}\n\n${USAGE}`);
    return 1;
  }

  let text: string;
  try {
    text = await readSource(parsed.file, opts.input);
  } catch (error) {
    err(`r12-csvstat: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  try {
    const rendered = render(text, parsed.json, parsed.groupBy, parsed.columns, parsed.delimiter);
    if (rendered === "") return 0;
    for (const line of rendered.split("\n")) out(line);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const label = parsed.file === "-" ? "standard input" : parsed.file;
    err(`r12-csvstat: ${JSON.stringify(label)}: ${message}`);
    return 1;
  }
}

function render(
  csv: string,
  json: boolean,
  groupBy: string | undefined,
  columns: readonly string[] | undefined,
  delimiter: string,
): string {
  if (groupBy === undefined) {
    const stats = pick(analyzeCsv(csv, delimiter), columns);
    return json ? formatJson(stats) : formatTable(stats);
  }
  // Validate the selection even when every group is empty.
  if (columns !== undefined) selectColumns(analyzeCsv(csv, delimiter), columns);
  const groups = groupCsv(csv, groupBy, delimiter).map((group) => ({
    group: group.group,
    columns: pick(group.columns, columns),
  }));
  return json ? formatGroupsJson(groups) : formatGroups(groups);
}

function pick(stats: readonly ColumnStats[], columns: readonly string[] | undefined): ColumnStats[] {
  return columns === undefined ? [...stats] : selectColumns(stats, columns);
}

interface ParsedArgs {
  file: string;
  json: boolean;
  groupBy?: string;
  columns?: string[];
  delimiter: string;
}

function parseArgs(argv: string[]): { ok: true } & ParsedArgs | { ok: false; message: string } {
  let file: string | undefined;
  let json = false;
  let groupBy: string | undefined;
  let columns: string[] | undefined;
  let delimiter = ",";
  let sawDelimiter = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--columns" || arg.startsWith("--columns=")) {
      const raw = arg === "--columns" ? argv[++i] : arg.slice("--columns=".length);
      if (raw === undefined || raw.trim() === "") return { ok: false, message: "--columns: missing column" };
      const names = raw.split(",").map((name) => name.trim());
      if (names.some((name) => name === "")) return { ok: false, message: "--columns: empty column name" };
      columns ??= [];
      columns.push(...names);
      continue;
    }
    const delimiterFlag = takeDelimiter(arg, argv[i + 1]);
    if (delimiterFlag.kind === "invalid") return { ok: false, message: delimiterFlag.message };
    if (delimiterFlag.kind === "value") {
      if (sawDelimiter) return { ok: false, message: "--delimiter: specified more than once" };
      sawDelimiter = true;
      delimiter = delimiterFlag.delimiter;
      if (delimiterFlag.consumedNext) i++;
      continue;
    }
    if (arg === "--group-by" || arg.startsWith("--group-by=")) {
      const raw = arg === "--group-by" ? argv[++i] : arg.slice("--group-by=".length);
      const column = raw?.trim() ?? "";
      if (column === "") return { ok: false, message: "--group-by: missing column" };
      if (groupBy !== undefined) return { ok: false, message: "--group-by: specified more than once" };
      groupBy = column;
      continue;
    }
    if (arg === "-") {
      if (file !== undefined) return { ok: false, message: `unexpected argument: ${arg}` };
      file = arg;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, message: `unknown option: ${arg}` };
    if (file !== undefined) return { ok: false, message: `unexpected argument: ${arg}` };
    file = arg;
  }
  if (file === undefined) return { ok: false, message: "expected a CSV file" };
  return { ok: true, file, json, groupBy, columns, delimiter };
}

function takeDelimiter(
  arg: string,
  next: string | undefined,
): { kind: "no" } | { kind: "value"; delimiter: string; consumedNext: boolean } | { kind: "invalid"; message: string } {
  let flag: string;
  let raw: string | undefined;
  let consumedNext = false;
  if (arg === "--delimiter" || arg.startsWith("--delimiter=")) {
    flag = "--delimiter";
    raw = arg === "--delimiter" ? next : arg.slice("--delimiter=".length);
    consumedNext = arg === "--delimiter";
  } else if (arg === "-d" || (arg.startsWith("-d") && !arg.startsWith("--"))) {
    flag = "-d";
    raw = arg === "-d" ? next : arg.slice(2);
    consumedNext = arg === "-d";
  } else {
    return { kind: "no" };
  }
  if (raw === undefined || raw === "") return { kind: "invalid", message: `${flag}: missing delimiter` };
  const delimiter = raw === "\\t" ? "\t" : raw;
  if (delimiter.length !== 1 || delimiter === '"' || delimiter === "\n" || delimiter === "\r" || delimiter === "\0") {
    return { kind: "invalid", message: `${flag}: invalid delimiter ${raw}` };
  }
  return { kind: "value", delimiter, consumedNext };
}

async function readSource(file: string, input: string | undefined): Promise<string> {
  if (file === "-") {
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

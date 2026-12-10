import { readFile } from "node:fs/promises";
import { formatGroups, formatGroupsJson, formatJson, formatTable } from "./format.ts";
import { analyzeCsv, groupCsv, selectColumns, type ColumnStats } from "./stats.ts";

const USAGE = `Usage: r11-csvstat [--json] [--columns <name,...>] [--group-by <column>] <file>

Print count, min, max, mean, median, and distinct for each column of a CSV file.
The first row is the header. Pass - to read standard input.

count is the number of nonempty cells. distinct is how many different nonempty
cell texts appear; surrounding whitespace stays part of the text. Empty and
whitespace-only cells are ignored. min, max, mean, and median cover finite
numbers (signs, decimals, and scientific notation) and print "-" when the
column has none. Median is the middle value, or the average of the two middle
values when the count is even. Other text still counts toward count and distinct.

--group-by repeats those statistics for each distinct value of a column, in the
order the values first appear. The group label is the cell text with surrounding
whitespace removed, so a whitespace-only cell shares the blank group. --columns
keeps only the named columns, in the order given. Repeat the option or separate
names with commas; surrounding whitespace is ignored and a repeated name is
reported once. --json prints the statistics as a JSON array. With --group-by,
each element is {"group", "columns"}.

The header is required. Names must be unique and nonempty, and every row must
have the same number of columns. Quoted commas, doubled quotes, and embedded
newlines are supported. Blank lines are skipped.

Options:
  --json                 Print JSON instead of a table
  --columns <name,...>   Columns to report, in this order
  --group-by <column>    Statistics for each value of this column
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
    err(`r11-csvstat: ${parsed.message}\n\n${USAGE}`);
    return 1;
  }

  let text: string;
  try {
    text = await readSource(parsed.file, opts.input);
  } catch (error) {
    err(`r11-csvstat: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  try {
    const rendered = render(text, parsed.json, parsed.groupBy, parsed.columns);
    if (rendered === "") return 0;
    for (const line of rendered.split("\n")) out(line);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const label = parsed.file === "-" ? "standard input" : parsed.file;
    err(`r11-csvstat: ${JSON.stringify(label)}: ${message}`);
    return 1;
  }
}

function render(
  csv: string,
  json: boolean,
  groupBy: string | undefined,
  columns: readonly string[] | undefined,
): string {
  if (groupBy === undefined) {
    const stats = pick(analyzeCsv(csv), columns);
    return json ? formatJson(stats) : formatTable(stats);
  }
  // Validate the selection even when every group is empty.
  if (columns !== undefined) selectColumns(analyzeCsv(csv), columns);
  const groups = groupCsv(csv, groupBy).map((group) => ({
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
}

function parseArgs(argv: string[]): { ok: true } & ParsedArgs | { ok: false; message: string } {
  let file: string | undefined;
  let json = false;
  let groupBy: string | undefined;
  let columns: string[] | undefined;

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
  return { ok: true, file, json, groupBy, columns };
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

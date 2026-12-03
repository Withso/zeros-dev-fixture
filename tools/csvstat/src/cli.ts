#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { analyzeCsv, type ColumnStats } from "./index.js";

const USAGE = `Usage: csvstat [--json] [--columns <name,...>] <file.csv>

Options:
  --json                Print a JSON array instead of a table.
  --columns <name,...>  Select column names in the order listed; may be repeated.
  -h, --help            Show this help.
`;

class UsageError extends Error {}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatTable(stats: readonly ColumnStats[]): string {
  const headers = ["column", "count", "min", "max", "mean", "distinct"];
  const rows = stats.map((stat) => [
    // Keep headers containing control characters on one terminal line.
    JSON.stringify(stat.column).slice(1, -1),
    String(stat.count),
    stat.min === null ? "-" : String(stat.min),
    stat.max === null ? "-" : String(stat.max),
    stat.mean === null ? "-" : String(stat.mean),
    String(stat.distinct),
  ]);
  const widths = headers.map((header, index) =>
    rows.reduce((width, row) => Math.max(width, row[index]!.length), header.length),
  );

  return `${[headers, ...rows].map((row) =>
    row.map((cell, index) => index === 0
      ? cell.padEnd(widths[index]!)
      : cell.padStart(widths[index]!),
    ).join("  "),
  ).join("\n")}\n`;
}

async function main(args: string[]): Promise<void> {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        json: { type: "boolean", default: false },
        columns: { type: "string", multiple: true },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error: unknown) {
    throw new UsageError(errorMessage(error));
  }

  const { values, positionals } = parsed;
  if (values.help) {
    process.stdout.write(USAGE);
    return;
  }

  const [file] = positionals;
  if (positionals.length !== 1 || !file) {
    throw new UsageError("Expected exactly one CSV file.");
  }

  const columns = values.columns?.flatMap((list) => list.split(",").map((name) => name.trim()));
  if (columns?.some((name) => name === "")) {
    throw new UsageError("--columns requires a comma-separated list of nonempty column names.");
  }

  const csv = await readFile(file, "utf8");
  let stats: ColumnStats[];
  try {
    stats = analyzeCsv(csv);
  } catch (error: unknown) {
    throw new Error(`${JSON.stringify(file)}: ${errorMessage(error)}`, { cause: error });
  }
  const byColumn = new Map(stats.map((stat) => [stat.column, stat]));
  const selected = columns === undefined ? stats : [...new Set(columns)].map((name) => {
    const stat = byColumn.get(name);
    if (stat === undefined) {
      throw new UsageError(`Unknown column ${JSON.stringify(name)}.`);
    }
    return stat;
  });

  process.stdout.write(values.json
    ? `${JSON.stringify(selected, null, 2)}\n`
    : formatTable(selected));
}

main(process.argv.slice(2)).catch((error: unknown) => {
  process.stderr.write(`csvstat: ${errorMessage(error)}\n`);
  if (error instanceof UsageError) process.stderr.write(USAGE);
  process.exitCode = error instanceof UsageError ? 2 : 1;
});

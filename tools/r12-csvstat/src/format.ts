import type { ColumnStats, GroupStats } from "./stats.ts";

const HEADERS = ["column", "count", "nulls", "nums", "sum", "mean", "q1", "median", "q3", "stdev", "min", "max", "range", "distinct", "len", "mode", "freq"] as const;

export function formatTable(stats: readonly ColumnStats[]): string {
  const rows = stats.map((stat) => [
    // Keep a header that contains a newline or tab on one table row.
    JSON.stringify(stat.column).slice(1, -1),
    String(stat.count),
    String(stat.nulls),
    String(stat.nums),
    formatNumber(stat.sum),
    formatNumber(stat.mean),
    formatNumber(stat.q1),
    formatNumber(stat.median),
    formatNumber(stat.q3),
    formatNumber(stat.stdev),
    formatNumber(stat.min),
    formatNumber(stat.max),
    formatNumber(stat.range),
    String(stat.distinct),
    formatNumber(stat.len),
    stat.mode === null ? "-" : JSON.stringify(stat.mode).slice(1, -1),
    formatNumber(stat.freq),
  ]);
  const widths = HEADERS.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => row[index]!.length)),
  );
  const line = (cells: readonly string[]) =>
    cells
      .map((cell, index) => (index === 0 ? cell.padEnd(widths[index]!) : cell.padStart(widths[index]!)))
      .join("  ");
  return [line(HEADERS), ...rows.map(line)].join("\n");
}

function formatNumber(value: number | null): string {
  return value === null ? "-" : String(value);
}

export function formatJson(stats: readonly ColumnStats[]): string {
  return JSON.stringify(stats, null, 2);
}

export function formatGroups(groups: readonly GroupStats[]): string {
  return groups
    .map((group) => `group ${JSON.stringify(group.group)}\n${formatTable(group.columns)}`)
    .join("\n\n");
}

export function formatGroupsJson(groups: readonly GroupStats[]): string {
  return JSON.stringify(groups, null, 2);
}

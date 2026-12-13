export type ReportFormat = "table" | "markdown";

/** Aligned text table. Columns are separated by two spaces. */
export function alignTable(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((cells) => cells[index].length)),
  );
  const line = (cells: readonly string[]) =>
    cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join("  ").trimEnd();
  return [line(headers), line(widths.map((width) => "-".repeat(width))), ...rows.map((row) => line(row))].join("\n");
}

function escapeCell(cell: string): string {
  return cell.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

/** GitHub-style Markdown table. Pipes inside cells are escaped. */
export function markdownTable(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const head = `| ${headers.map(escapeCell).join(" | ")} |`;
  const rule = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${row.map(escapeCell).join(" | ")} |`);
  return [head, rule, ...body].join("\n");
}

export function renderReport(
  format: ReportFormat,
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  return format === "table" ? alignTable(headers, rows) : markdownTable(headers, rows);
}

/** `2 violations (1 outside, 1 not semver).` Zero counts omit the breakdown. */
export function summaryLine(
  count: number,
  singular: string,
  plural: string,
  parts: readonly (readonly [string, number])[],
): string {
  const head = `${count} ${count === 1 ? singular : plural}`;
  const shown = parts.filter(([, n]) => n > 0).map(([label, n]) => `${n} ${label}`);
  return shown.length === 0 ? `${head}.` : `${head} (${shown.join(", ")}).`;
}

export function emitReport(
  out: (line: string) => void,
  format: ReportFormat,
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  summary: string,
  emptyMessage: string,
): void {
  if (rows.length === 0) {
    out(emptyMessage);
    out(summary);
    return;
  }
  out(renderReport(format, headers, rows));
  out(summary);
}

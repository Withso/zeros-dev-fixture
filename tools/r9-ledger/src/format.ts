import { accountActivity, entriesInMonth, type TrialBalance } from "./ledger.ts";
import { addCents, formatAmount } from "./money.ts";
import type { Entry } from "./types.ts";

export function renderTable(
  headers: string[],
  rows: string[][],
  align: Array<"left" | "right">,
  footer?: string[],
): string {
  const samples = footer === undefined ? rows : [...rows, footer];
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...samples.map((row) => (row[index] ?? "").length)),
  );
  const line = (cells: string[]) =>
    cells
      .map((cell, index) =>
        align[index] === "right" ? cell.padStart(widths[index]) : cell.padEnd(widths[index]),
      )
      .join("  ")
      .trimEnd();
  const separator = widths.map((width) => "-".repeat(width)).join("  ");
  const lines = [line(headers), separator, ...rows.map(line)];
  if (footer !== undefined) lines.push(separator, line(footer));
  return lines.join("\n");
}

export function formatBalance(trial: TrialBalance, emptyMessage: string): string {
  if (trial.considered === 0) return emptyMessage;
  if (trial.rows.length === 0) return "No open balances.";
  const body = trial.rows.map((row) => [
    row.account,
    row.debit === 0 ? "" : formatAmount(row.debit),
    row.credit === 0 ? "" : formatAmount(row.credit),
  ]);
  return renderTable(
    ["Account", "Debit", "Credit"],
    body,
    ["left", "right", "right"],
    ["Total", formatAmount(trial.totalDebit), formatAmount(trial.totalCredit)],
  );
}

export function formatReport(month: string, entries: Entry[], base?: string, tags: string[] = []): string {
  const selected = entriesInMonth(entries, month);
  if (selected.length === 0) {
    return tags.length === 0 ? `No entries in ${month}.` : `No entries tagged ${tags.join(" and ")} in ${month}.`;
  }
  const journal = selected.flatMap((entry) =>
    entry.postings.map((posting) => [
      String(entry.id),
      entry.date,
      entry.description,
      posting.account,
      posting.debit === 0 ? "" : formatAmount(posting.debit),
      posting.credit === 0 ? "" : formatAmount(posting.credit),
    ]),
  );
  const activityRows = accountActivity(selected);
  let totalDebit = 0;
  let totalCredit = 0;
  for (const row of activityRows) {
    totalDebit = addCents(totalDebit, row.debit);
    totalCredit = addCents(totalCredit, row.credit);
  }
  if (totalDebit !== totalCredit) throw new Error("Month activity does not balance.");
  const activity = activityRows.map((row) => [
    row.account,
    row.debit === 0 ? "" : formatAmount(row.debit),
    row.credit === 0 ? "" : formatAmount(row.credit),
  ]);
  const noun = selected.length === 1 ? "entry" : "entries";
  const tagged = tags.length === 0 ? "" : `, tagged ${tags.join(" and ")}`;
  const title = base === undefined
    ? `Month ${month} (${selected.length} ${noun}${tagged})`
    : `Month ${month} in ${base} (${selected.length} ${noun}${tagged})`;
  return [
    title,
    "",
    renderTable(
      ["ID", "Date", "Description", "Account", "Debit", "Credit"],
      journal,
      ["left", "left", "left", "left", "right", "right"],
    ),
    "",
    "Account activity",
    renderTable(
      ["Account", "Debit", "Credit"],
      activity,
      ["left", "right", "right"],
      ["Total", formatAmount(totalDebit), formatAmount(totalCredit)],
    ),
  ].join("\n");
}

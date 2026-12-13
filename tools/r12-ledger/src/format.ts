import { accountActivity, entriesInMonth, type DetailedTrial, type StatementLine, type TrialBalance } from "./ledger.ts";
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

export function formatReport(month: string, entries: Entry[], tags: string[] = []): string {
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
  return [
    `Month ${month} (${selected.length} ${noun}${tagged})`,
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

function formatSide(balance: number): string {
  if (balance > 0) return `${formatAmount(balance)} DR`;
  if (balance < 0) return `${formatAmount(-balance)} CR`;
  return formatAmount(0);
}

export function formatDetailedTrial(trial: DetailedTrial, emptyMessage: string): string {
  if (trial.considered === 0) return emptyMessage;
  const body = trial.rows.map((row) => [
    row.account,
    formatAmount(row.debit),
    formatAmount(row.credit),
    formatSide(row.balance),
  ]);
  return renderTable(
    ["Account", "Debits", "Credits", "Balance"],
    body,
    ["left", "right", "right", "right"],
    ["Total", formatAmount(trial.totalDebit), formatAmount(trial.totalCredit), formatAmount(0)],
  );
}

export function formatAccountStatement(account: string, lines: StatementLine[]): string {
  const noun = lines.length === 1 ? "posting" : "postings";
  const body = lines.map((line) => [
    line.date,
    String(line.id),
    line.description,
    line.debit === 0 ? "" : formatAmount(line.debit),
    line.credit === 0 ? "" : formatAmount(line.credit),
    formatSide(line.balance),
  ]);
  let totalDebit = 0;
  let totalCredit = 0;
  for (const line of lines) {
    totalDebit = addCents(totalDebit, line.debit);
    totalCredit = addCents(totalCredit, line.credit);
  }
  const ending = lines[lines.length - 1].balance;
  return [
    `${account} (${lines.length} ${noun})`,
    "",
    renderTable(
      ["Date", "ID", "Description", "Debit", "Credit", "Balance"],
      body,
      ["left", "left", "left", "right", "right", "right"],
      ["Total", "", "", formatAmount(totalDebit), formatAmount(totalCredit), formatSide(ending)],
    ),
  ].join("\n");
}

export function formatFind(entries: Entry[], account?: string): string {
  const noun = entries.length === 1 ? "entry" : "entries";
  const journal = entries.flatMap((entry) =>
    entry.postings
      .filter((posting) => account === undefined || posting.account === account)
      .map((posting) => [
        String(entry.id),
        entry.date,
        entry.description,
        posting.account,
        posting.debit === 0 ? "" : formatAmount(posting.debit),
        posting.credit === 0 ? "" : formatAmount(posting.credit),
      ]),
  );
  return [
    `${entries.length} matching ${noun}`,
    "",
    renderTable(
      ["ID", "Date", "Description", "Account", "Debit", "Credit"],
      journal,
      ["left", "left", "left", "left", "right", "right"],
    ),
  ].join("\n");
}

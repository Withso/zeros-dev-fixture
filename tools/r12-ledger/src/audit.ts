import { trialBalance } from "./ledger.ts";
import { addCents, formatAmount } from "./money.ts";
import { accountKind } from "./periods.ts";
import { recurringDate } from "./recurring.ts";
import type { Entry, Posting } from "./types.ts";
import { isRealDate, isRealMonth } from "./validate/dates.ts";
import { accountIssue } from "./validate/text.ts";

export interface AuditIssue {
  code: "unbalanced" | "duplicate-id" | "closed-period" | "unknown-account";
  message: string;
  id?: number;
  account?: string;
  month?: string;
}

interface StoredBalance {
  account: string;
  debit: number;
  credit: number;
}

interface ClosedSnapshot {
  month: string;
  balances: StoredBalance[] | undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function entryLabel(id: number | undefined, index: number): string {
  return id === undefined ? `entries[${index}]` : `Entry #${id}`;
}

function readClosed(value: unknown): ClosedSnapshot[] {
  if (!Array.isArray(value)) return [];
  const closed: ClosedSnapshot[] = [];
  for (const item of value) {
    if (typeof item === "string" && isRealMonth(item)) {
      closed.push({ month: item, balances: undefined });
      continue;
    }
    if (!isObject(item) || typeof item.month !== "string" || !isRealMonth(item.month)) continue;
    if (!Array.isArray(item.balances)) {
      closed.push({ month: item.month, balances: undefined });
      continue;
    }
    const balances: StoredBalance[] = [];
    for (const balance of item.balances) {
      if (!isObject(balance) || typeof balance.account !== "string") continue;
      if (!isSafeInt(balance.debit) || !isSafeInt(balance.credit)) continue;
      balances.push({ account: balance.account, debit: balance.debit, credit: balance.credit });
    }
    closed.push({ month: item.month, balances });
  }
  return closed;
}

function validPosting(value: unknown): Posting | undefined {
  if (!isObject(value)) return undefined;
  if (accountIssue(value.account, "Account")) return undefined;
  if (!isSafeInt(value.debit) || value.debit < 0 || !isSafeInt(value.credit) || value.credit < 0) return undefined;
  if ((value.debit === 0) === (value.credit === 0)) return undefined;
  return { account: value.account as string, debit: value.debit, credit: value.credit };
}

function monthSettled(entries: Entry[], month: string): boolean {
  const nets = new Map<string, number>();
  for (const entry of entries) {
    if (entry.date.slice(0, 7) !== month) continue;
    for (const posting of entry.postings) {
      if (accountKind(posting.account) === undefined) continue;
      const current = nets.get(posting.account) ?? 0;
      nets.set(posting.account, addCents(current, posting.debit - posting.credit));
    }
  }
  for (const balance of nets.values()) {
    if (balance !== 0) return false;
  }
  return true;
}

export function auditLedger(parsed: unknown): AuditIssue[] {
  if (!isObject(parsed) || !Array.isArray(parsed.entries)) {
    throw new Error('Invalid ledger file: missing "entries" array.');
  }
  const issues: AuditIssue[] = [];
  const seen = new Set<number>();
  const valid: Entry[] = [];
  const validIds = new Set<number>();
  const entryMonths: Array<{ id: number | undefined; index: number; date: string; month: string; valid: boolean }> = [];

  parsed.entries.forEach((value, index) => {
    const record = isObject(value) ? value : undefined;
    const id = record !== undefined && isSafeInt(record.id) && record.id > 0 ? record.id : undefined;
    const label = entryLabel(id, index);
    if (id !== undefined && seen.has(id)) {
      issues.push({ code: "duplicate-id", id, message: `Duplicate entry id ${id}.` });
    }
    if (id !== undefined) seen.add(id);

    const postings = record !== undefined && Array.isArray(record.postings) ? record.postings : undefined;
    if (postings !== undefined) {
      postings.forEach((posting, postingIndex) => {
        const account = isObject(posting) ? posting.account : undefined;
        if (accountIssue(account, "Account")) {
          const shown = typeof account === "string" ? account : "";
          issues.push({
            code: "unknown-account",
            ...(id === undefined ? {} : { id }),
            ...(typeof account === "string" ? { account } : {}),
            message: shown === ""
              ? `${label} posting ${postingIndex + 1} has an unknown account.`
              : `${label} posting ${postingIndex + 1} has unknown account "${shown}".`,
          });
        }
      });
    }

    let balanced = false;
    if (postings === undefined || postings.length < 2) {
      issues.push({
        code: "unbalanced",
        ...(id === undefined ? {} : { id }),
        message: `${label} is unbalanced.`,
      });
    } else {
      let debit = 0;
      let credit = 0;
      let numeric = true;
      for (const posting of postings) {
        if (!isObject(posting) || !isSafeInt(posting.debit) || posting.debit < 0 || !isSafeInt(posting.credit) || posting.credit < 0) {
          numeric = false;
          break;
        }
        try {
          debit = addCents(debit, posting.debit);
          credit = addCents(credit, posting.credit);
        } catch {
          numeric = false;
          break;
        }
      }
      if (!numeric || debit !== credit) {
        const detail = numeric
          ? `debits (${formatAmount(debit)}) must equal credits (${formatAmount(credit)})`
          : "is unbalanced";
        issues.push({
          code: "unbalanced",
          ...(id === undefined ? {} : { id }),
          message: `${label} ${detail}.`,
        });
      } else {
        balanced = true;
      }
    }

    const date = record !== undefined && typeof record.date === "string" && isRealDate(record.date) ? record.date : undefined;
    const duplicate = id !== undefined && validIds.has(id);
    const parsedPostings = postings?.map(validPosting);
    const postingsOk = parsedPostings !== undefined && parsedPostings.length >= 2 && parsedPostings.every((posting) => posting !== undefined);
    const usable = balanced && date !== undefined && id !== undefined && !duplicate && postingsOk;
    if (usable) {
      valid.push({
        id,
        date,
        description: "audit",
        postings: parsedPostings as Posting[],
      });
      validIds.add(id);
    }
    if (date !== undefined) entryMonths.push({ id, index, date, month: date.slice(0, 7), valid: usable });
  });

  for (const period of readClosed(parsed.closedPeriods)) {
    const end = recurringDate(period.month, 31);
    const considered = valid.filter((entry) => entry.date <= end);
    let matches = false;
    if (period.balances !== undefined) {
      try {
        const actual = trialBalance(considered).rows;
        const stored = period.balances.filter((row) => row.debit !== 0 || row.credit !== 0);
        const left = actual.map((row) => `${row.account}\0${row.debit}\0${row.credit}`).sort();
        const right = stored.map((row) => `${row.account}\0${row.debit}\0${row.credit}`).sort();
        matches = left.length === right.length && left.every((item, index) => item === right[index]);
      } catch {
        matches = false;
      }
    } else {
      matches = monthSettled(valid, period.month);
    }
    const accounts = new Set(considered.flatMap((entry) => entry.postings.map((posting) => posting.account)));
    for (const balance of period.balances ?? []) {
      if (accountIssue(balance.account, "Account") || !accounts.has(balance.account)) {
        issues.push({
          code: "unknown-account",
          account: balance.account,
          month: period.month,
          message: `Unknown account "${balance.account}" in closed period ${period.month}.`,
        });
      }
    }
    for (const entry of entryMonths) {
      if (entry.month !== period.month) continue;
      if (matches && entry.valid) continue;
      issues.push({
        code: "closed-period",
        ...(entry.id === undefined ? {} : { id: entry.id }),
        month: period.month,
        message: `${entryLabel(entry.id, entry.index)} date ${entry.date} is in closed period ${period.month}.`,
      });
    }
  }
  return issues;
}

export function formatAudit(issues: AuditIssue[], json: boolean): string {
  if (!json) return issues.length === 0 ? "No issues." : issues.map((issue) => issue.message).join("\n");
  return JSON.stringify({
    issues: issues.map((issue) => ({
      code: issue.code,
      ...(issue.id === undefined ? {} : { id: issue.id }),
      ...(issue.month === undefined ? {} : { month: issue.month }),
      ...(issue.account === undefined ? {} : { account: issue.account }),
      message: issue.message,
    })),
  }, null, 2);
}

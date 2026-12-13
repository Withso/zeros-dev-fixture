import { UsageError } from "../errors.ts";

export const MAX_DESCRIPTION = 200;
export const MAX_ACCOUNT = 80;

export const CONTROL = /[\u0000-\u001F\u007F\u2028\u2029]/;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function textIssue(value: unknown, label: string, max: number): string | null {
  if (typeof value !== "string") return `${label} must be a string`;
  if (value.length === 0 || value !== value.trim()) {
    return `${label} must be non-empty and have no surrounding whitespace`;
  }
  if (CONTROL.test(value)) return `${label} cannot contain control characters`;
  if (value.length > max) return `${label} must be at most ${max} characters`;
  return null;
}

export function descriptionIssue(value: unknown, label: string): string | null {
  const issue = textIssue(value, label, MAX_DESCRIPTION);
  if (issue) return issue;
  if (!HAS_LETTER_OR_DIGIT.test(value as string)) return `${label} must contain a letter or digit`;
  return null;
}

export function accountIssue(value: unknown, label: string): string | null {
  const issue = textIssue(value, label, MAX_ACCOUNT);
  if (issue) return issue;
  const parts = (value as string).split(":");
  if (parts.some((part) => part !== part.trim())) {
    return `${label} segments must not have surrounding whitespace`;
  }
  if (parts.some((part) => part.length === 0)) return `${label} must not have empty segments`;
  if (parts.some((part) => !HAS_LETTER_OR_DIGIT.test(part))) {
    return `${label} must contain a letter or digit in each segment`;
  }
  return null;
}

export function parseDescription(raw: string): string {
  const description = typeof raw === "string" ? raw.trim() : "";
  if (!description) throw new UsageError("Description is required.");
  const issue = descriptionIssue(description, "Description");
  if (!issue) return description;
  if (issue.includes("control characters")) throw new UsageError("Description cannot contain control characters.");
  if (issue.includes("at most")) throw new UsageError(`Description must be at most ${MAX_DESCRIPTION} characters.`);
  throw new UsageError("Description must contain a letter or digit.");
}

export function parseAccount(raw: string): string {
  if (typeof raw !== "string" || raw.trim() === "") throw new UsageError("Account is required.");
  const account = raw.trim().split(":").map((part) => part.trim()).join(":");
  const issue = accountIssue(account, "Account");
  if (!issue) return account;
  if (issue.includes("control characters")) throw new UsageError("Account cannot contain control characters.");
  if (issue.includes("at most")) throw new UsageError(`Account must be at most ${MAX_ACCOUNT} characters.`);
  if (issue.includes("empty segments")) throw new UsageError("Account must not have empty segments.");
  throw new UsageError("Account must contain a letter or digit in each segment.");
}

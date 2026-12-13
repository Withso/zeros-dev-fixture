import { UsageError } from "./errors.ts";

// Integer cents keep 0.10 + 0.20 equal to 0.30. Binary floats do not.
export function parseAmount(raw: string): number {
  if (typeof raw !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(raw)) {
    throw new UsageError(
      `Invalid amount "${raw}". Use a positive number with at most two decimal places.`,
    );
  }
  const [whole, fraction = ""] = raw.split(".");
  const normalized = `${whole}${fraction.padEnd(2, "0")}`.replace(/^0+/, "") || "0";
  const cents = Number(normalized);
  if (!Number.isSafeInteger(cents) || cents <= 0 || String(cents) !== normalized) {
    throw new UsageError(
      `Invalid amount "${raw}". Use a positive number with at most two decimal places.`,
    );
  }
  return cents;
}

export function formatAmount(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new Error("Amount overflow.");
  const negative = cents < 0;
  const digits = String(Math.abs(cents)).padStart(3, "0");
  return `${negative ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export function addCents(left: number, right: number): number {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) {
    throw new Error("Amount overflow.");
  }
  const sum = left + right;
  if (!Number.isSafeInteger(sum)) throw new Error("Amount overflow.");
  return sum;
}

export function subtractCents(left: number, right: number): number {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) {
    throw new Error("Amount overflow.");
  }
  const difference = left - right;
  if (!Number.isSafeInteger(difference)) throw new Error("Amount overflow.");
  return difference;
}

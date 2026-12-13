export { parseAmount } from "./validate/amount.ts";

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

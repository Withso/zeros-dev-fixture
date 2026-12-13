import { UsageError } from "../errors.ts";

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

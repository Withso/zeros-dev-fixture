import { existsSync, readFileSync, statSync } from "node:fs";
import { optionValue } from "./args.ts";
import { UsageError } from "./errors.ts";
import { addCents } from "./money.ts";
import { parseStorePath } from "./paths.ts";
import type { Entry, Posting } from "./types.ts";

export interface Rate {
  numerator: number;
  scale: number;
}

export interface RateTable {
  base: string;
  rates: Map<string, Rate>;
}

export function parseCurrency(raw: string): string {
  if (!/^[A-Z]{3}$/.test(raw)) {
    throw new UsageError(`Invalid currency "${raw}". Use a three-letter code such as USD.`);
  }
  return raw;
}

export function takeOption(args: string[], flag: string, message: string): { rest: string[]; value?: string } {
  const rest: string[] = [];
  let value: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag || arg.startsWith(`${flag}=`)) {
      const parsed = optionValue(args, i, flag, message);
      if (value !== undefined) throw new UsageError(`${flag} may only be given once.`);
      value = parsed.value;
      i = parsed.next;
    } else {
      rest.push(arg);
    }
  }
  return { rest, value };
}

function roundHalfUp(sum: number, divisor: number): number {
  const half = Math.floor(divisor / 2);
  const shifted = sum + half;
  if (!Number.isSafeInteger(shifted)) throw new Error("Amount overflow.");
  return Math.floor(shifted / divisor);
}

function parseRate(raw: string, label: string): Rate {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(raw)) {
    throw new Error(`${label} must be a positive number with at most six decimal places`);
  }
  const [whole, fraction = ""] = raw.split(".");
  const scale = 10 ** fraction.length;
  const numerator = Number(`${whole}${fraction}`);
  if (!Number.isSafeInteger(numerator) || numerator <= 0) {
    throw new Error(`${label} must be a positive number with at most six decimal places`);
  }
  return { numerator, scale };
}

function failRates(path: string, detail: string): never {
  throw new Error(`Invalid rates file ${path}: ${detail}`);
}

export function loadRates(path: string): RateTable {
  if (!existsSync(path)) throw new Error(`Could not read ${path}: file not found.`);
  if (statSync(path).isDirectory()) {
    throw new Error(`Could not read ${path}: the path is a directory, not a rates file.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`Could not parse ${path}: ${(error as Error).message}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    failRates(path, `expected an object with "base" and "rates"`);
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.base !== "string" || !/^[A-Z]{3}$/.test(record.base)) {
    failRates(path, `"base" must be a three-letter code`);
  }
  if (typeof record.rates !== "object" || record.rates === null || Array.isArray(record.rates)) {
    failRates(path, `"rates" must be an object`);
  }
  const rates = new Map<string, Rate>();
  for (const [code, value] of Object.entries(record.rates as Record<string, unknown>)) {
    if (!/^[A-Z]{3}$/.test(code)) failRates(path, `currency "${code}" must be a three-letter code`);
    if (typeof value !== "string") failRates(path, `rate for ${code} must be a string`);
    let rate: Rate;
    try {
      rate = parseRate(value, `rate for ${code}`);
    } catch (error) {
      failRates(path, (error as Error).message);
    }
    if (code === record.base && rate.numerator !== rate.scale) {
      failRates(path, `rate for ${code} must be 1 because it is the base currency`);
    }
    rates.set(code, rate);
  }
  return { base: record.base, rates };
}

export function ratesFromArg(value: string | undefined): RateTable | undefined {
  if (value === undefined) return undefined;
  return loadRates(parseStorePath(value, "--rates"));
}

function convertCents(cents: number, rate: Rate): number {
  if (cents === 0 || rate.numerator === rate.scale) return cents;
  const product = cents * rate.numerator;
  if (!Number.isSafeInteger(product)) throw new Error("Amount overflow.");
  return roundHalfUp(product, rate.scale);
}

function rateFor(entry: Entry, rates: RateTable): Rate | undefined {
  const code = entry.currency ?? rates.base;
  if (code === rates.base) return undefined;
  const rate = rates.rates.get(code);
  if (rate === undefined) throw new Error(`No exchange rate for ${code}.`);
  return rate;
}

export function postingsInBase(entry: Entry, rates: RateTable): Posting[] {
  const rate = rateFor(entry, rates);
  if (rate === undefined) return entry.postings;
  const converted = entry.postings.map((posting) => ({
    account: posting.account,
    debit: convertCents(posting.debit, rate),
    credit: convertCents(posting.credit, rate),
  }));
  let debit = 0;
  let credit = 0;
  for (const posting of converted) {
    debit = addCents(debit, posting.debit);
    credit = addCents(credit, posting.credit);
  }
  if (debit === credit) return converted;
  if (debit > credit) {
    const index = lastSide(entry.postings, "credit");
    converted[index].credit = addCents(converted[index].credit, debit - credit);
  } else {
    const index = lastSide(entry.postings, "debit");
    converted[index].debit = addCents(converted[index].debit, credit - debit);
  }
  return converted;
}

function lastSide(postings: Posting[], side: "debit" | "credit"): number {
  for (let index = postings.length - 1; index >= 0; index--) {
    if (postings[index][side] > 0) return index;
  }
  throw new Error("Trial balance does not balance.");
}

export function assertNativeOrRates(entries: Entry[], rates: RateTable | undefined): void {
  if (rates !== undefined) return;
  const tagged = entries
    .filter((entry) => entry.currency !== undefined)
    .sort((left, right) => left.id - right.id)[0];
  if (tagged !== undefined) {
    throw new Error(`Entry #${tagged.id} is in ${tagged.currency}. Pass --rates to convert to the base currency.`);
  }
}

export function formatMoney(amount: string, currency?: string): string {
  return currency === undefined ? amount : `${amount} ${currency}`;
}

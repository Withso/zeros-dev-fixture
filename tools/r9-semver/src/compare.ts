import { assertVersion, type SemVer } from "./version.ts";

export type VersionInput = string | SemVer;

function read(input: VersionInput): SemVer {
  return typeof input === "string" ? assertVersion(input) : input;
}

function identifierOrder(a: string | number, b: string | number): -1 | 0 | 1 {
  if (typeof a === "number" && typeof b === "number") {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (typeof a === "number") return -1;
  if (typeof b === "number") return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Precedence comparison. Build metadata is ignored.
 * Returns -1 when `left` is lower, 1 when it is higher, and 0 when equal.
 */
export function compare(left: VersionInput, right: VersionInput): -1 | 0 | 1 {
  const a = read(left);
  const b = read(right);
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;

  const ap = a.prerelease;
  const bp = b.prerelease;
  if (ap.length === 0 && bp.length === 0) return 0;
  if (ap.length === 0) return 1;
  if (bp.length === 0) return -1;

  const shared = Math.min(ap.length, bp.length);
  for (let i = 0; i < shared; i++) {
    const order = identifierOrder(ap[i], bp[i]);
    if (order !== 0) return order;
  }
  return ap.length < bp.length ? -1 : ap.length > bp.length ? 1 : 0;
}

export function eq(left: VersionInput, right: VersionInput): boolean {
  return compare(left, right) === 0;
}

export function neq(left: VersionInput, right: VersionInput): boolean {
  return compare(left, right) !== 0;
}

export function gt(left: VersionInput, right: VersionInput): boolean {
  return compare(left, right) === 1;
}

export function gte(left: VersionInput, right: VersionInput): boolean {
  return compare(left, right) >= 0;
}

export function lt(left: VersionInput, right: VersionInput): boolean {
  return compare(left, right) === -1;
}

export function lte(left: VersionInput, right: VersionInput): boolean {
  return compare(left, right) <= 0;
}

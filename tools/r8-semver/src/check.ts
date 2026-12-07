import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { covers } from "./range.ts";

export const DEP_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

export type DepField = (typeof DEP_FIELDS)[number];

export type ViolationReason = "outside" | "not-semver";

export interface Violation {
  file: string;
  field: DepField;
  name: string;
  spec: string;
  reason: ViolationReason;
}

const SKIP_DIRS = new Set(["node_modules", ".git"]);

export class CheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckError";
  }
}

function posix(rel: string): string {
  return rel.split(sep).join("/");
}

function skipped(rel: string): boolean {
  return posix(rel).split("/").some((part) => SKIP_DIRS.has(part));
}

async function packageFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries
    .map((entry) => entry.toString())
    .filter((rel) => rel === "package.json" || rel.endsWith(`${sep}package.json`) || rel.endsWith("/package.json"))
    .filter((rel) => !skipped(rel))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

async function readPackage(abs: string, rel: string): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await readFile(abs, "utf8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CheckError(`cannot read ${rel}: ${detail}`);
  }
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new CheckError(`expected an object in ${rel}`);
    }
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof CheckError) throw error;
    throw new CheckError(`invalid JSON in ${rel}`);
  }
}

function reasonFor(range: string, spec: string): ViolationReason | null {
  const declared = spec.trim();
  if (!declared) return "not-semver";
  try {
    return covers(range, declared) ? null : "outside";
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("invalid range:")) return "not-semver";
    throw error;
  }
}

/**
 * Find dependency declarations under `dir` that are not covered by `range`.
 * A declaration violates the range when it can select a version outside it,
 * or when it is not a semver range at all.
 */
export async function findViolations(dir: string, range: string): Promise<Violation[]> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new CheckError(`not a directory: ${dir}`);
  try {
    covers(range, "0.0.0");
  } catch (error) {
    throw new CheckError(error instanceof Error ? error.message : String(error));
  }

  const violations: Violation[] = [];
  for (const rel of await packageFiles(dir)) {
    const file = posix(rel);
    const pkg = await readPackage(join(dir, rel), file);
    for (const field of DEP_FIELDS) {
      const block = pkg[field];
      if (!block || typeof block !== "object" || Array.isArray(block)) continue;
      const names = Object.keys(block).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const name of names) {
        const raw = (block as Record<string, unknown>)[name];
        const spec = typeof raw === "string" ? raw : String(raw);
        const reason = typeof raw === "string" ? reasonFor(range, raw) : "not-semver";
        if (!reason) continue;
        violations.push({ file, field, name, spec, reason });
      }
    }
  }
  return violations;
}

export function formatViolation(violation: Violation, range: string): string {
  const why = violation.reason === "not-semver"
    ? "is not a semver range"
    : `does not satisfy ${range}`;
  return `${violation.file} [${violation.field}] ${violation.name}: ${violation.spec} ${why}`;
}

export interface CheckReport {
  range: string;
  ok: boolean;
  violations: Array<{
    file: string;
    field: DepField;
    name: string;
    spec: string;
    reason: ViolationReason;
  }>;
}

export function formatReport(range: string, violations: readonly Violation[]): string {
  const report: CheckReport = {
    range,
    ok: violations.length === 0,
    violations: violations.map((violation) => ({
      file: violation.file,
      field: violation.field,
      name: violation.name,
      spec: violation.spec,
      reason: violation.reason,
    })),
  };
  return JSON.stringify(report, null, 2);
}

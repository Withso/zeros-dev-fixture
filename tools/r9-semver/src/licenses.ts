import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { CheckError, DEP_FIELDS, type DepField } from "./check.ts";
import { listPackageJsonFiles, toPosix } from "./packages.ts";

export type LicenseStatus = "allowed" | "denied" | "unknown";

export interface LicenseUse {
  file: string;
  field: DepField;
  name: string;
  license: string | null;
  status: LicenseStatus;
}

const SPDX_KEYWORD = new Set(["OR", "AND", "WITH"]);

function licenseIds(license: string): string[] {
  const ids: string[] = [];
  for (const match of license.matchAll(/[A-Za-z0-9][A-Za-z0-9.+-]*/g)) {
    if (!SPDX_KEYWORD.has(match[0])) ids.push(match[0]);
  }
  return ids;
}

/** True when the license string is a denied id or an expression that uses one. */
export function isDenied(license: string, deny: ReadonlySet<string>): boolean {
  if (deny.has(license)) return true;
  return licenseIds(license).some((id) => deny.has(id));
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

async function loadLicenses(file: string): Promise<Map<string, string>> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CheckError(`cannot read licenses: ${detail}`);
  }
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    throw new CheckError(`invalid JSON in ${file}`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CheckError(`expected an object in ${file}`);
  }
  const licenses = new Map<string, string>();
  for (const [name, license] of Object.entries(value)) {
    if (typeof license !== "string" || license.trim() === "") {
      throw new CheckError(`invalid license for ${name}`);
    }
    licenses.set(name, license.trim());
  }
  return licenses;
}

/**
 * Every dependency under `dir`, with the license from `licensesFile`.
 * A row is denied when its license is one of `deny`, or an OR/AND expression
 * that includes one of those ids.
 */
export async function findLicenses(
  dir: string,
  licensesFile: string,
  deny: readonly string[],
): Promise<LicenseUse[]> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new CheckError(`not a directory: ${dir}`);
  const catalog = await loadLicenses(licensesFile);
  const denied = new Set(deny);
  const rows: LicenseUse[] = [];

  for (const rel of await listPackageJsonFiles(dir)) {
    const file = toPosix(rel);
    const pkg = await readPackage(join(dir, rel), file);
    for (const field of DEP_FIELDS) {
      const block = pkg[field];
      if (!block || typeof block !== "object" || Array.isArray(block)) continue;
      const names = Object.keys(block).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const name of names) {
        const license = catalog.get(name) ?? null;
        const status: LicenseStatus = license === null
          ? "unknown"
          : isDenied(license, denied) ? "denied" : "allowed";
        rows.push({ file, field, name, license, status });
      }
    }
  }
  return rows;
}

export function formatLicense(row: LicenseUse): string {
  const license = row.license ?? "unknown";
  const flag = row.status === "denied" ? " denied" : "";
  return `${row.file} [${row.field}] ${row.name}: ${license}${flag}`;
}

export function formatLicensesReport(rows: readonly LicenseUse[], deny: readonly string[]): string {
  const denied = [...deny].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify({
    ok: rows.every((row) => row.status !== "denied"),
    deny: denied,
    dependencies: rows,
  }, null, 2);
}

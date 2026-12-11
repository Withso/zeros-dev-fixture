import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { CheckError, DEP_FIELDS, type DepField } from "./check.ts";
import { listPackageJsonFiles, toPosix } from "./packages.ts";
import { parse } from "./version.ts";
import { versionDrift, type Drift } from "./range.ts";

export interface Outdated {
  file: string;
  field: DepField;
  name: string;
  range: string;
  latest: string;
  drift: Drift;
}

const HEADERS = ["Package", "Range", "Latest", "Drift", "Field", "File"];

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

async function loadLatest(file: string): Promise<Map<string, string>> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CheckError(`cannot read latest versions: ${detail}`);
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
  const catalog = new Map<string, string>();
  for (const [name, version] of Object.entries(value)) {
    if (typeof version !== "string" || !parse(version.trim())) {
      throw new CheckError(`invalid latest version for ${name}`);
    }
    catalog.set(name, version.trim());
  }
  return catalog;
}

/**
 * Dependencies whose declared range does not accept the catalog's latest version.
 * Packages missing from the catalog, and specs that are not semver ranges, are skipped.
 */
export async function findOutdated(dir: string, latestFile: string): Promise<Outdated[]> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new CheckError(`not a directory: ${dir}`);
  const catalog = await loadLatest(latestFile);
  const outdated: Outdated[] = [];

  for (const rel of await listPackageJsonFiles(dir)) {
    const file = toPosix(rel);
    const pkg = await readPackage(join(dir, rel), file);
    for (const field of DEP_FIELDS) {
      const block = pkg[field];
      if (!block || typeof block !== "object" || Array.isArray(block)) continue;
      const names = Object.keys(block).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const name of names) {
        const raw = (block as Record<string, unknown>)[name];
        const latest = catalog.get(name);
        if (typeof raw !== "string" || latest === undefined) continue;
        let drift: Drift | null;
        try {
          drift = versionDrift(raw.trim(), latest);
        } catch (error) {
          if (error instanceof Error && error.message.startsWith("invalid range:")) continue;
          throw error;
        }
        if (!drift) continue;
        outdated.push({ file, field, name, range: raw.trim(), latest, drift });
      }
    }
  }
  return outdated;
}

export function formatOutdatedTable(rows: readonly Outdated[]): string {
  const body = rows.map((row) => [row.name, row.range, row.latest, row.drift, row.field, row.file]);
  const widths = HEADERS.map((header, index) =>
    Math.max(header.length, ...body.map((cells) => cells[index].length)),
  );
  const line = (cells: string[]) => cells.map((cell, index) => cell.padEnd(widths[index])).join("  ").trimEnd();
  return [line(HEADERS), line(widths.map((width) => "-".repeat(width))), ...body.map(line)].join("\n");
}

export function formatOutdatedReport(rows: readonly Outdated[]): string {
  return JSON.stringify({ ok: rows.length === 0, outdated: rows }, null, 2);
}

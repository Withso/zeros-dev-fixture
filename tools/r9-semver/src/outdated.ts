import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { CheckError, DEP_FIELDS, type DepField } from "./check.ts";
import { compare } from "./compare.ts";
import { listPackageJsonFiles, toPosix } from "./packages.ts";
import { versionDrift, type Drift } from "./range.ts";
import { format, parse, type SemVer } from "./version.ts";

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

function parsedVersions(name: string, value: unknown): SemVer[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new CheckError(`invalid versions for ${name}`);
  }
  const versions: SemVer[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") throw new CheckError(`invalid versions for ${name}`);
    const parsed = parse(entry.trim());
    if (!parsed) throw new CheckError(`invalid versions for ${name}`);
    versions.push(parsed);
  }
  return versions;
}

export function highestVersion(versions: readonly SemVer[]): SemVer {
  let best = versions[0];
  for (const version of versions) {
    if (compare(version, best) > 0) best = version;
  }
  return best;
}

/** Package name to every available version, highest not required to be first. */
export async function loadCatalog(file: string): Promise<Map<string, SemVer[]>> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CheckError(`cannot read versions: ${detail}`);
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
  const catalog = new Map<string, SemVer[]>();
  for (const [name, versions] of Object.entries(value)) {
    catalog.set(name, parsedVersions(name, versions));
  }
  return catalog;
}

/**
 * Dependencies whose declared range does not accept the highest available version.
 * Packages missing from the catalog, and specs that are not semver ranges, are skipped.
 */
export async function findOutdated(dir: string, versionsFile: string): Promise<Outdated[]> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new CheckError(`not a directory: ${dir}`);
  const catalog = await loadCatalog(versionsFile);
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
        const available = catalog.get(name);
        if (typeof raw !== "string" || available === undefined) continue;
        const latest = format(highestVersion(available));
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

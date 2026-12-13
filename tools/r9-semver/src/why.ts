import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { CheckError, DEP_FIELDS, type DepField } from "./check.ts";
import { compare } from "./compare.ts";
import { loadCatalog } from "./outdated.ts";
import { listPackageJsonFiles, toPosix } from "./packages.ts";
import { intersectRanges, satisfies } from "./range.ts";
import { format, type SemVer } from "./version.ts";

export interface Declaration {
  file: string;
  field: DepField;
  range: string;
}

export interface Explanation {
  name: string;
  declarations: Declaration[];
  ranges: string[];
  intersection: string | null;
  available: string[];
  satisfies: string[];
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

function unique(ranges: readonly string[]): string[] {
  const seen: string[] = [];
  for (const range of ranges) {
    if (!seen.includes(range)) seen.push(range);
  }
  return seen;
}

function isSemverRange(range: string): boolean {
  try {
    satisfies("0.0.0", range);
    return true;
  } catch {
    return false;
  }
}

function intersectionOf(ranges: readonly string[]): string | null {
  const distinct = unique(ranges);
  if (distinct.length === 0 || distinct.some((range) => !isSemverRange(range))) return null;
  if (distinct.length === 1) return distinct[0];
  let current = distinct[0];
  for (let i = 1; i < distinct.length; i++) {
    const next = intersectRanges(current, distinct[i]);
    if (!next) return null;
    current = next;
  }
  return current;
}

function sortedVersions(versions: readonly SemVer[]): string[] {
  return versions
    .map((version, index) => ({ version, index, text: format(version) }))
    .sort((a, b) => compare(a.version, b.version) || a.index - b.index)
    .filter((entry, index, all) => all.findIndex((other) => other.text === entry.text) === index)
    .map((entry) => entry.text);
}

function satisfiesAll(version: string, ranges: readonly string[]): boolean {
  if (ranges.length === 0 || ranges.some((range) => !isSemverRange(range))) return false;
  return ranges.every((range) => satisfies(version, range));
}

async function declarationsFor(dir: string, name: string): Promise<Declaration[]> {
  const declarations: Declaration[] = [];
  for (const rel of await listPackageJsonFiles(dir)) {
    const file = toPosix(rel);
    const pkg = await readPackage(join(dir, rel), file);
    for (const field of DEP_FIELDS) {
      const block = pkg[field];
      if (!block || typeof block !== "object" || Array.isArray(block)) continue;
      if (!Object.hasOwn(block, name)) continue;
      const raw = (block as Record<string, unknown>)[name];
      declarations.push({
        file,
        field,
        range: typeof raw === "string" ? raw.trim() : String(raw),
      });
    }
  }
  return declarations;
}

/**
 * Where `name` is declared under `dir`, which ranges apply, and which catalog
 * versions satisfy every one of those ranges.
 */
export async function explainDependency(dir: string, name: string, versionsFile: string): Promise<Explanation> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new CheckError(`not a directory: ${dir}`);
  const catalog = await loadCatalog(versionsFile);
  const declarations = await declarationsFor(dir, name);
  const ranges = unique(declarations.map((declaration) => declaration.range));
  const available = sortedVersions(catalog.get(name) ?? []);
  return {
    name,
    declarations,
    ranges,
    intersection: intersectionOf(ranges),
    available,
    satisfies: available.filter((version) => satisfiesAll(version, ranges)),
  };
}

export function formatExplanation(explanation: Explanation): string[] {
  if (explanation.declarations.length === 0) return [`${explanation.name} is not declared.`];
  const lines = [explanation.name];
  for (const declaration of explanation.declarations) {
    lines.push(`  ${declaration.file} [${declaration.field}] ${declaration.range}`);
  }
  lines.push(`ranges: ${explanation.ranges.join(", ")}`);
  lines.push(`intersection: ${explanation.intersection ?? "none"}`);
  lines.push(`available: ${explanation.available.join(", ") || "none"}`);
  lines.push(`satisfies all: ${explanation.satisfies.join(", ") || "none"}`);
  return lines;
}

export function formatWhyReport(explanation: Explanation): string {
  const report: Record<string, unknown> = {
    ok: explanation.satisfies.length > 0,
    name: explanation.name,
    declarations: explanation.declarations,
    ranges: explanation.ranges,
    intersection: explanation.intersection,
    available: explanation.available,
    satisfies: explanation.satisfies,
  };
  if (explanation.declarations.length === 0) report.error = `${explanation.name} is not declared`;
  return JSON.stringify(report, null, 2);
}

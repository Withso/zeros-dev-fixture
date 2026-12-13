import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { CheckError, DEP_FIELDS, type DepField } from "./check.ts";
import { listPackageJsonFiles, toPosix } from "./packages.ts";
import { intersectRanges } from "./range.ts";

export interface Declaration {
  file: string;
  field: DepField;
  range: string;
}

export interface Duplicate {
  name: string;
  status: "overlap" | "conflict";
  intersection: string | null;
  declarations: Declaration[];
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

function intersectionOf(ranges: readonly string[]): string | null {
  let current = ranges[0];
  for (let i = 1; i < ranges.length; i++) {
    current = intersectRanges(current, ranges[i]) ?? "";
    if (!current) return null;
  }
  return current;
}

/**
 * Dependencies declared with more than one distinct range under `dir`.
 * `intersection` is the versions every declaration accepts, or null when
 * those ranges do not overlap or one of them is not semver.
 */
export async function findDuplicates(dir: string): Promise<Duplicate[]> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new CheckError(`not a directory: ${dir}`);

  const groups = new Map<string, Declaration[]>();
  for (const rel of await listPackageJsonFiles(dir)) {
    const file = toPosix(rel);
    const pkg = await readPackage(join(dir, rel), file);
    for (const field of DEP_FIELDS) {
      const block = pkg[field];
      if (!block || typeof block !== "object" || Array.isArray(block)) continue;
      const names = Object.keys(block).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const name of names) {
        const raw = (block as Record<string, unknown>)[name];
        const range = typeof raw === "string" ? raw.trim() : String(raw);
        const declarations = groups.get(name) ?? [];
        declarations.push({ file, field, range });
        groups.set(name, declarations);
      }
    }
  }

  const duplicates: Duplicate[] = [];
  const names = [...groups.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const name of names) {
    const declarations = groups.get(name) ?? [];
    if (declarations.length < 2) continue;
    const distinct = new Set(declarations.map((declaration) => declaration.range));
    if (distinct.size < 2) continue;
    let intersection: string | null;
    try {
      intersection = intersectionOf(declarations.map((declaration) => declaration.range));
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("invalid range:")) intersection = null;
      else throw error;
    }
    duplicates.push({
      name,
      status: intersection === null ? "conflict" : "overlap",
      intersection,
      declarations,
    });
  }
  return duplicates;
}

export function formatDuplicate(duplicate: Duplicate): string[] {
  const header = duplicate.intersection === null
    ? `${duplicate.name}  conflict`
    : `${duplicate.name}  ${duplicate.intersection}`;
  const lines = [header];
  for (const declaration of duplicate.declarations) {
    lines.push(`  ${declaration.file} [${declaration.field}] ${declaration.range}`);
  }
  return lines;
}

export function formatDedupeReport(duplicates: readonly Duplicate[]): string {
  return JSON.stringify({ ok: duplicates.length === 0, duplicates }, null, 2);
}

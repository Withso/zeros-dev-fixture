import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CheckError, DEP_FIELDS, type DepField } from "./check.ts";
import { compare } from "./compare.ts";
import { loadCatalog } from "./outdated.ts";
import { listPackageJsonFiles, toPosix } from "./packages.ts";
import { covers, lowerBounds, maxMajor, satisfies } from "./range.ts";
import { format, parse, type SemVer } from "./version.ts";

export type SuggestReason = "violation" | "outdated" | "both";

export interface Suggestion {
  file: string;
  field: DepField;
  name: string;
  from: string;
  to: string;
  latest: string;
  reason: SuggestReason;
}

function core(version: SemVer): string {
  return format({
    major: version.major,
    minor: version.minor,
    patch: version.patch,
    prerelease: version.prerelease,
    build: [],
  });
}

function isRange(spec: string): boolean {
  try {
    covers(spec, "0.0.0");
    return true;
  } catch {
    return false;
  }
}

function shapeRank(range: string): number {
  if (range.startsWith("^")) return 2;
  if (range.startsWith("~")) return 1;
  return 0;
}

function narrower(candidate: string, best: string): boolean {
  const candidateFitsInBest = covers(best, candidate);
  const bestFitsInCandidate = covers(candidate, best);
  if (candidateFitsInBest && !bestFitsInCandidate) return true;
  if (bestFitsInCandidate && !candidateFitsInBest) return false;
  return shapeRank(candidate) < shapeRank(best);
}

function narrowest(ranges: readonly string[]): string | null {
  if (ranges.length === 0) return null;
  return ranges.reduce((best, candidate) => (narrower(candidate, best) ? candidate : best));
}

function forms(anchor: string): string[] {
  return [anchor, `~${anchor}`, `^${anchor}`];
}

function allowed(candidate: string, target: SemVer, policy: string, preserve: string | null): boolean {
  try {
    if (!satisfies(core(target), candidate)) return false;
    if (!covers(policy, candidate)) return false;
    if (preserve !== null && !covers(candidate, preserve)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Narrowest `^`, `~`, or exact range that admits `target`.
 * When `preserve` is set, the range must also accept every version that spec accepts.
 */
function choose(target: SemVer, policy: string, anchors: readonly string[], preserve: string | null): string | null {
  const candidates = [...new Set(anchors.flatMap(forms))];
  return narrowest(candidates.filter((candidate) => allowed(candidate, target, policy, preserve)));
}

function ceilingFor(spec: string, policy: string): number | null {
  try {
    return maxMajor(spec);
  } catch {
    return maxMajor(policy);
  }
}

function highestAllowed(versions: readonly SemVer[], ceiling: number | null, policy: string): SemVer | null {
  let best: SemVer | null = null;
  for (const version of versions) {
    if (ceiling !== null && version.major > ceiling) continue;
    if (!satisfies(core(version), policy)) continue;
    if (!best || compare(version, best) > 0) best = version;
  }
  return best;
}

function anchorsFor(spec: string, target: SemVer): string[] {
  const anchors = [core(target)];
  if (!isRange(spec)) return anchors;
  try {
    for (const floor of lowerBounds(spec)) anchors.push(core(floor));
  } catch {
    // The current spec is not a range, so only the target can anchor a suggestion.
  }
  return anchors;
}

/**
 * The replacement range for one declaration, or null when no change is needed.
 * A suggestion never selects a version from a higher major than the declaration
 * already allows. Violations are narrowed. Outdated ranges are widened only as
 * far as `^`, `~`, or an exact pin requires.
 */
export function suggestRange(current: string, versions: readonly string[], policy: string): string | null {
  const parsed: SemVer[] = [];
  for (const version of versions) {
    const semver = parse(version.trim());
    if (!semver) throw new Error(`invalid semver: ${version}`);
    parsed.push(semver);
  }
  if (parsed.length === 0) return null;
  const decision = decide(current.trim(), parsed, policy);
  return decision?.to ?? null;
}

function decide(
  spec: string,
  versions: readonly SemVer[],
  policy: string,
): { to: string; latest: string; reason: SuggestReason } | null {
  const ceiling = ceilingFor(spec, policy);
  const target = highestAllowed(versions, ceiling, policy);
  if (!target) return null;
  const latest = core(target);
  const range = isRange(spec);
  const violates = !range || !covers(policy, spec);
  const outdated = range && !satisfies(latest, spec);
  if (!violates && !outdated) return null;

  const preserve = violates ? null : spec;
  let to = choose(target, policy, anchorsFor(spec, target), preserve);
  if (!to && !violates) to = choose(target, policy, [latest], null);
  if (!to || to === spec) return null;
  const reason: SuggestReason = violates && outdated ? "both" : violates ? "violation" : "outdated";
  return { to, latest, reason };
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

/**
 * Suggestions for dependencies that violate `policy` or do not accept the
 * newest available version inside the major they already allow.
 */
export async function findSuggestions(dir: string, policy: string, versionsFile: string): Promise<Suggestion[]> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new CheckError(`not a directory: ${dir}`);
  try {
    covers(policy, "0.0.0");
  } catch (error) {
    throw new CheckError(error instanceof Error ? error.message : String(error));
  }
  const catalog = await loadCatalog(versionsFile);
  const suggestions: Suggestion[] = [];

  for (const rel of await listPackageJsonFiles(dir)) {
    const file = toPosix(rel);
    const pkg = await readPackage(join(dir, rel), file);
    for (const field of DEP_FIELDS) {
      const block = pkg[field];
      if (!block || typeof block !== "object" || Array.isArray(block)) continue;
      const names = Object.keys(block).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const name of names) {
        const available = catalog.get(name);
        if (!available) continue;
        const raw = (block as Record<string, unknown>)[name];
        const from = typeof raw === "string" ? raw.trim() : String(raw);
        const decision = decide(from, available, policy);
        if (!decision) continue;
        suggestions.push({ file, field, name, from, ...decision });
      }
    }
  }
  return suggestions;
}

/** Write suggestion targets back into the package.json files under `dir`. */
export async function writeSuggestions(dir: string, suggestions: readonly Suggestion[]): Promise<void> {
  const byFile = new Map<string, Suggestion[]>();
  for (const suggestion of suggestions) {
    const group = byFile.get(suggestion.file);
    if (group) group.push(suggestion);
    else byFile.set(suggestion.file, [suggestion]);
  }
  for (const [file, rows] of byFile) {
    const abs = join(dir, file);
    const pkg = await readPackage(abs, file);
    for (const row of rows) {
      const block = pkg[row.field];
      if (!block || typeof block !== "object" || Array.isArray(block)) continue;
      (block as Record<string, unknown>)[row.name] = row.to;
    }
    await writeFile(abs, `${JSON.stringify(pkg, null, 2)}\n`);
  }
}

export function formatSuggestion(suggestion: Suggestion): string {
  return `${suggestion.file} [${suggestion.field}] ${suggestion.name}: ${suggestion.from} -> ${suggestion.to}`;
}

export function formatSuggestReport(suggestions: readonly Suggestion[]): string {
  return JSON.stringify({ ok: suggestions.length === 0, suggestions }, null, 2);
}

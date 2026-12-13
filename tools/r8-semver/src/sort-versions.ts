import { compareBuild } from "./compare.ts";
import { parse } from "./version.ts";

export interface SortVersionsOptions {
  reverse?: boolean;
  unique?: boolean;
}

/** Sort one version per line. Blank lines are ignored. Invalid versions throw. */
export function sortVersions(text: string, options: SortVersionsOptions = {}): string[] {
  const versions: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const token = line.trim();
    if (!token) continue;
    if (!parse(token)) throw new Error(`invalid semver: ${token}`);
    versions.push(token);
  }

  versions.sort((left, right) => compareBuild(left, right));
  const ordered = options.unique ? uniqueInOrder(versions) : versions;
  return options.reverse ? [...ordered].reverse() : ordered;
}

function uniqueInOrder(sorted: readonly string[]): string[] {
  const kept: string[] = [];
  for (const version of sorted) {
    const previous = kept.at(-1);
    if (previous !== undefined && compareBuild(previous, version) === 0) continue;
    kept.push(version);
  }
  return kept;
}

import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { bump, type Release } from "./bump.ts";
import { CheckError } from "./check.ts";
import { listPackageJsonFiles, toPosix } from "./packages.ts";

export interface VersionBump {
  file: string;
  from: string;
  to: string;
}

export interface BumpPackagesOptions {
  dryRun?: boolean;
  preid?: string;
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

function nextVersion(file: string, raw: string, release: Release, preid?: string): string {
  try {
    return bump(raw.trim(), release, preid);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith("invalid semver:")) throw new CheckError(`invalid version in ${file}: ${raw}`);
    throw error;
  }
}

/**
 * Bump the top-level `version` of every package.json under `dir`.
 * Files without a version are skipped. Nothing is written when `dryRun` is set,
 * or when a version cannot be bumped.
 */
export async function bumpPackageVersions(
  dir: string,
  release: Release,
  options: BumpPackagesOptions = {},
): Promise<VersionBump[]> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new CheckError(`not a directory: ${dir}`);

  const planned: Array<VersionBump & { abs: string; pkg: Record<string, unknown> }> = [];
  for (const rel of await listPackageJsonFiles(dir)) {
    const file = toPosix(rel);
    const abs = join(dir, rel);
    const pkg = await readPackage(abs, file);
    if (!Object.hasOwn(pkg, "version")) continue;
    const raw = pkg.version;
    if (typeof raw !== "string") throw new CheckError(`version in ${file} is not a string`);
    const from = raw.trim();
    planned.push({ abs, file, pkg, from, to: nextVersion(file, from, release, options.preid) });
  }

  if (!options.dryRun) {
    for (const item of planned) {
      item.pkg.version = item.to;
      await writeFile(item.abs, `${JSON.stringify(item.pkg, null, 2)}\n`);
    }
  }

  return planned.map(({ file, from, to }) => ({ file, from, to }));
}

export function formatBump(change: VersionBump, dryRun: boolean): string {
  const suffix = dryRun ? " (dry run)" : "";
  return `${change.file}: ${change.from} -> ${change.to}${suffix}`;
}

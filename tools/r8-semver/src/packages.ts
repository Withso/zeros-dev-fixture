import { readdir } from "node:fs/promises";
import { sep } from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git"]);

export function toPosix(rel: string): string {
  return rel.split(sep).join("/");
}

/** package.json paths under `dir`, relative to `dir`, skipping node_modules and .git. */
export async function listPackageJsonFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries
    .map((entry) => entry.toString())
    .filter((rel) => rel === "package.json" || rel.endsWith(`${sep}package.json`) || rel.endsWith("/package.json"))
    .filter((rel) => !toPosix(rel).split("/").some((part) => SKIP_DIRS.has(part)))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

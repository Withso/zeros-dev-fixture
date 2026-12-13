import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CheckError, DEP_FIELDS, type DepField } from "./check.ts";
import { compare } from "./compare.ts";
import { loadCatalog } from "./outdated.ts";
import { listPackageJsonFiles, toPosix } from "./packages.ts";
import { satisfies } from "./range.ts";
import { format, type SemVer } from "./version.ts";

export interface Pin {
  file: string;
  field: DepField;
  name: string;
  from: string;
  to: string;
}

export interface PinPlan {
  pins: Pin[];
  diffs: string[];
}

const CONTEXT = 3;

interface Edit {
  type: " " | "+" | "-";
  line: string;
  oldLine: number;
  newLine: number;
}

function linesOf(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  if (text.endsWith("\n")) lines.pop();
  return lines;
}

function edits(before: string[], after: string[]): Edit[] {
  const dp = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      dp[i][j] = before[i] === after[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const script: Array<{ type: " " | "+" | "-"; line: string }> = [];
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length) {
    if (before[i] === after[j]) {
      script.push({ type: " ", line: before[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      script.push({ type: "-", line: before[i] });
      i++;
    } else {
      script.push({ type: "+", line: after[j] });
      j++;
    }
  }
  while (i < before.length) script.push({ type: "-", line: before[i++] });
  while (j < after.length) script.push({ type: "+", line: after[j++] });

  let oldLine = 1;
  let newLine = 1;
  return script.map((edit) => {
    const tagged = { ...edit, oldLine, newLine };
    if (edit.type !== "+") oldLine++;
    if (edit.type !== "-") newLine++;
    return tagged;
  });
}

/** Unified diff of two texts. An unchanged file produces an empty string. */
export function unifiedDiff(file: string, before: string, after: string): string {
  if (before === after) return "";
  const tagged = edits(linesOf(before), linesOf(after));
  const changed = tagged.map((edit, index) => (edit.type === " " ? -1 : index)).filter((index) => index >= 0);
  if (changed.length === 0) return "";

  const hunks: Array<{ start: number; end: number }> = [];
  for (const index of changed) {
    const start = Math.max(0, index - CONTEXT);
    const end = Math.min(tagged.length - 1, index + CONTEXT);
    const last = hunks[hunks.length - 1];
    if (last && start <= last.end + 1) last.end = Math.max(last.end, end);
    else hunks.push({ start, end });
  }

  const body = hunks.map(({ start, end }) => {
    const slice = tagged.slice(start, end + 1);
    const oldStart = slice.find((edit) => edit.type !== "+")?.oldLine ?? 0;
    const newStart = slice.find((edit) => edit.type !== "-")?.newLine ?? 0;
    const oldCount = slice.filter((edit) => edit.type !== "+").length;
    const newCount = slice.filter((edit) => edit.type !== "-").length;
    const header = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
    return [header, ...slice.map((edit) => `${edit.type}${edit.line}`)].join("\n");
  }).join("\n");
  return `--- ${file}\n+++ ${file}\n${body}\n`;
}

function highestSatisfying(range: string, versions: readonly SemVer[]): string | null {
  let best: SemVer | null = null;
  for (const version of versions) {
    let matches = false;
    try {
      matches = satisfies(format(version), range);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("invalid range:")) return null;
      throw error;
    }
    if (!matches) continue;
    if (!best || compare(version, best) > 0) best = version;
    else if (compare(version, best) === 0 && version.build.length < best.build.length) best = version;
  }
  return best ? format(best) : null;
}

async function readPackage(abs: string, rel: string): Promise<{ text: string; pkg: Record<string, unknown> }> {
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
    return { text, pkg: value as Record<string, unknown> };
  } catch (error) {
    if (error instanceof CheckError) throw error;
    throw new CheckError(`invalid JSON in ${rel}`);
  }
}

/**
 * Pin each semver dependency range to the highest catalog version it accepts.
 * `--dry-run` returns the unified diff and leaves files unchanged.
 */
export async function pinRanges(dir: string, versionsFile: string, dryRun = false): Promise<PinPlan> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new CheckError(`not a directory: ${dir}`);
  const catalog = await loadCatalog(versionsFile);
  const pins: Pin[] = [];
  const diffs: string[] = [];

  for (const rel of await listPackageJsonFiles(dir)) {
    const file = toPosix(rel);
    const abs = join(dir, rel);
    const { text, pkg } = await readPackage(abs, file);
    const filePins: Pin[] = [];
    for (const field of DEP_FIELDS) {
      const block = pkg[field];
      if (!block || typeof block !== "object" || Array.isArray(block)) continue;
      const names = Object.keys(block).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const name of names) {
        const raw = (block as Record<string, unknown>)[name];
        if (typeof raw !== "string") continue;
        const from = raw.trim();
        const versions = catalog.get(name);
        if (!versions) continue;
        const to = highestSatisfying(from, versions);
        if (!to || to === from) continue;
        (block as Record<string, unknown>)[name] = to;
        filePins.push({ file, field, name, from, to });
      }
    }
    if (filePins.length === 0) continue;
    const next = `${JSON.stringify(pkg, null, 2)}\n`;
    const diff = unifiedDiff(file, text, next);
    if (!diff) continue;
    pins.push(...filePins);
    diffs.push(diff);
    if (!dryRun) await writeFile(abs, next);
  }
  return { pins, diffs };
}

export function formatPin(pin: Pin): string {
  return `${pin.file} [${pin.field}] ${pin.name}: ${pin.from} -> ${pin.to}`;
}

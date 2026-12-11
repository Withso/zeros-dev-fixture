import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseLedger } from "./schema.ts";
import type { LedgerData } from "./types.ts";
import { parseStorePath } from "./validate/paths.ts";

export type { Entry, LedgerData, Posting } from "./types.ts";

export interface PathOptions {
  file?: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
}

// Precedence: explicit --file, then $R12_LEDGER_FILE, then ~/.r12-ledger.json.
export function resolveStorePath({ file, env = process.env, home = homedir() }: PathOptions = {}): string {
  if (file !== undefined) return resolve(parseStorePath(file, "--file"));
  const fromEnv = env.R12_LEDGER_FILE;
  if (fromEnv !== undefined && fromEnv.trim() !== "") return resolve(parseStorePath(fromEnv, "R12_LEDGER_FILE"));
  return join(home, ".r12-ledger.json");
}

export function emptyData(): LedgerData {
  return { nextId: 1, entries: [] };
}

export function load(path: string): LedgerData {
  if (!existsSync(path)) return emptyData();
  if (statSync(path).isDirectory()) {
    throw new Error(`Could not read ${path}: the path is a directory, not a ledger file.`);
  }
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(`Could not read ${path}: ${(error as Error).message}`);
  }
  if (raw.trim() === "") return emptyData();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Could not parse ${path}: ${(error as Error).message}`);
  }
  return parseLedger(path, parsed);
}

export function save(path: string, data: LedgerData): void {
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    // Write beside the destination and rename so a crash cannot leave a half-written ledger.
    writeFileSync(temporary, JSON.stringify(data, null, 2) + "\n", "utf8");
    renameSync(temporary, path);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // The temporary file may not exist when directory creation fails first.
    }
    throw new Error(`Could not write ${path}: ${(error as Error).message}`);
  }
}

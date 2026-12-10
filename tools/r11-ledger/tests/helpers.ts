import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { run, type RunResult } from "../src/cli.ts";

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "r11-ledger-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function tempFile(name = "ledger.json"): string {
  return join(tempDir(), name);
}

export function cli(args: string[], file: string): RunResult {
  return run(["--file", file, ...args], { env: {}, home: "/home/r11-ledger-unused" });
}

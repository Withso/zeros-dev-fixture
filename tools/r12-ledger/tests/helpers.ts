import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { run, type RunResult } from "../src/cli.ts";

export function tempFile(name = "ledger.json"): string {
  const dir = mkdtempSync(join(tmpdir(), "r12-ledger-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, name);
}

export function cli(args: string[], file: string): RunResult {
  return run(["--file", file, ...args], { env: {}, home: "/home/r12-ledger-unused" });
}

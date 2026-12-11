import { existsSync, readFileSync, statSync } from "node:fs";
import { auditLedger, formatAudit } from "../audit.ts";
import { UsageError } from "../errors.ts";

export function auditCommand(args: string[], path: string): { code: number; stdout: string } {
  let json = false;
  for (const arg of args) {
    if (arg === "--json") {
      if (json) throw new UsageError("--json may only be given once.");
      json = true;
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  if (!existsSync(path)) return { code: 0, stdout: formatAudit([], json) };
  if (statSync(path).isDirectory()) {
    throw new Error(`Could not read ${path}: the path is a directory, not a ledger file.`);
  }
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(`Could not read ${path}: ${(error as Error).message}`);
  }
  if (raw.trim() === "") return { code: 0, stdout: formatAudit([], json) };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Could not parse ${path}: ${(error as Error).message}`);
  }
  const issues = auditLedger(parsed);
  return { code: issues.length === 0 ? 0 : 1, stdout: formatAudit(issues, json) };
}

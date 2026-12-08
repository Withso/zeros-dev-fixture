import { findViolations, formatReport, formatViolation } from "./check.ts";

const USAGE = `Usage: r9-semver check [--json] <dir> <range>

check  Report package.json dependency declarations under <dir> that violate <range>.
       Scans nested package.json files, skipping node_modules and .git.
       Checks dependencies, devDependencies, optionalDependencies, and peerDependencies.
       A declaration violates the range when it can select a version outside it.
       Git, file, link, and tag specs are violations too. Quote a range that contains spaces.
       --json  Print one JSON report on stdout instead of text lines.

Exit status is 0 when every dependency is inside the range, 1 when any violate it,
and 2 when the arguments, the range, or a package.json cannot be used.`;

export interface RunOptions {
  out?: (line: string) => void;
  err?: (line: string) => void;
}

export async function run(argv: string[], opts: RunOptions = {}): Promise<number> {
  const out = opts.out ?? console.log;
  const err = opts.err ?? console.error;
  const [command, ...args] = argv;

  if (command === undefined || command === "help" || command === "--help" || command === "-h") {
    out(USAGE);
    return 0;
  }
  if (command !== "check") {
    err(`Unknown command: ${command}\n\n${USAGE}`);
    return 2;
  }

  const parsed = parseCheckArgs(args);
  if (!parsed.ok) {
    if (parsed.json) out(JSON.stringify({ ok: false, error: parsed.message }, null, 2));
    else err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }

  const { dir, range, json } = parsed;
  try {
    const violations = await findViolations(dir, range);
    if (json) {
      out(formatReport(range, violations));
      return violations.length === 0 ? 0 : 1;
    }
    if (violations.length === 0) {
      out(`No dependencies violate ${range}.`);
      return 0;
    }
    for (const violation of violations) out(formatViolation(violation, range));
    return 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (json) out(JSON.stringify({ ok: false, range, error: message }, null, 2));
    else err(message);
    return 2;
  }
}

interface ParsedCheck {
  ok: true;
  json: boolean;
  dir: string;
  range: string;
}

interface RejectedCheck {
  ok: false;
  json: boolean;
  message: string;
}

function parseCheckArgs(args: string[]): ParsedCheck | RejectedCheck {
  let json = false;
  const positionals: string[] = [];
  for (const arg of args) {
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json, message: `check: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 2) {
    return { ok: false, json, message: "check: expected <dir> <range>" };
  }
  return { ok: true, json, dir: positionals[0], range: positionals[1] };
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2));
}

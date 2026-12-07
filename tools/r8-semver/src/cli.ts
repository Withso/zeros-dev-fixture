import { bumpPackageVersions, formatBump } from "./bump-packages.ts";
import { bump, type Release } from "./bump.ts";
import { findViolations, formatReport, formatViolation } from "./check.ts";
import { findOutdated, formatOutdatedReport, formatOutdatedTable } from "./outdated.ts";

const USAGE = `Usage: r8-semver check [--json] <dir> <range>
       r8-semver bump [--dry-run] [--preid <id>] <dir> <major|minor|patch|prerelease>
       r8-semver outdated [--json] <dir> <latest.json>

check  Report package.json dependency declarations under <dir> that violate <range>.
       Scans nested package.json files, skipping node_modules and .git.
       Checks dependencies, devDependencies, optionalDependencies, and peerDependencies.
       Ranges can be comparators, caret or tilde, x-ranges (1.x, 1.2.*),
       hyphen ranges (1.2.3 - 2.3.4), and || unions. Quote a range that contains
       spaces. A declaration violates the range when a version it accepts falls
       outside the range. Git, file, link, and tag specs are violations too.
       --json  Print one JSON report on stdout instead of text lines.

bump   Rewrite the version field of package.json files under <dir>.
       Skips node_modules, .git, and files with no version field.
       --dry-run  Print the rewrites without writing files.
       --preid    Prerelease identifier. Only valid when the release is prerelease.

outdated  Compare dependency ranges under <dir> with a JSON object of latest
          versions. Prints major, minor, patch, or prerelease drift for ranges
          that do not accept the latest version. --json prints one JSON report.

Exit status is 0 on success, 1 when check or outdated finds results, and 2
when the arguments or a package.json cannot be used.`;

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
  if (command === "bump") return runBump(args, out, err);
  if (command === "outdated") return runOutdated(args, out, err);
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

const RELEASES = new Set<Release>(["major", "minor", "patch", "prerelease"]);

function isRelease(value: string): value is Release {
  return RELEASES.has(value as Release);
}

async function runBump(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const parsed = parseBumpArgs(args);
  if (!parsed.ok) {
    err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const changes = await bumpPackageVersions(parsed.dir, parsed.release, {
      dryRun: parsed.dryRun,
      preid: parsed.preid,
    });
    if (changes.length === 0) {
      out("No package versions to bump.");
      return 0;
    }
    for (const change of changes) out(formatBump(change, parsed.dryRun));
    return 0;
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

function parseBumpArgs(args: string[]): ParsedBump | RejectedCheck {
  let dryRun = false;
  let preid: string | undefined;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--preid" || arg.startsWith("--preid=")) {
      const value = arg === "--preid" ? args[++i] : arg.slice("--preid=".length);
      if (!value || value.startsWith("-")) return { ok: false, json: false, message: "bump: --preid requires an identifier" };
      preid = value;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json: false, message: `bump: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 2) {
    return { ok: false, json: false, message: "bump: expected <dir> <major|minor|patch|prerelease>" };
  }
  const [dir, release] = positionals;
  if (!isRelease(release)) return { ok: false, json: false, message: `bump: invalid release ${release}` };
  if (preid !== undefined && release !== "prerelease") {
    return { ok: false, json: false, message: "bump: --preid is only valid for prerelease" };
  }
  if (preid !== undefined) {
    try {
      bump("0.0.0", "prerelease", preid);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, json: false, message: `bump: ${message}` };
    }
  }
  return { ok: true, dir, release, dryRun, preid };
}

interface ParsedBump {
  ok: true;
  dir: string;
  release: Release;
  dryRun: boolean;
  preid?: string;
}

async function runOutdated(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const parsed = parseOutdatedArgs(args);
  if (!parsed.ok) {
    if (parsed.json) out(JSON.stringify({ ok: false, error: parsed.message }, null, 2));
    else err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const rows = await findOutdated(parsed.dir, parsed.latestFile);
    if (parsed.json) {
      out(formatOutdatedReport(rows));
      return rows.length === 0 ? 0 : 1;
    }
    if (rows.length === 0) {
      out("No outdated dependencies.");
      return 0;
    }
    out(formatOutdatedTable(rows));
    return 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (parsed.json) out(JSON.stringify({ ok: false, error: message }, null, 2));
    else err(message);
    return 2;
  }
}

function parseOutdatedArgs(args: string[]): ParsedOutdated | RejectedCheck {
  let json = false;
  const positionals: string[] = [];
  for (const arg of args) {
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json, message: `outdated: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 2) {
    return { ok: false, json, message: "outdated: expected <dir> <latest.json>" };
  }
  return { ok: true, json, dir: positionals[0], latestFile: positionals[1] };
}

interface ParsedOutdated {
  ok: true;
  json: boolean;
  dir: string;
  latestFile: string;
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
  process.exitCode = await run(process.argv.slice(2), {});
}

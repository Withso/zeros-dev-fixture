import { readFile } from "node:fs/promises";
import { bumpPackageVersions, formatBump } from "./bump-packages.ts";
import { bump, type Release } from "./bump.ts";
import { coerceVersion } from "./coerce.ts";
import { diffVersions } from "./compare.ts";
import { findViolations, formatReport, formatViolation } from "./check.ts";
import { intersectRanges } from "./range.ts";
import { parse } from "./version.ts";
import { findOutdated, formatOutdatedReport, formatOutdatedTable } from "./outdated.ts";
import { sortVersions } from "./sort-versions.ts";

const USAGE = `Usage: r8-semver check [--json] [--min-version <version>] <dir> <range>
       r8-semver bump [--dry-run] [--preid <id>] <dir> <major|minor|patch|prerelease>
       r8-semver outdated [--json] <dir> <latest.json>
       r8-semver sort [--reverse] [--unique] [file]
       r8-semver intersect <range> <range>
       r8-semver diff [--json] <version> <version>
       r8-semver coerce [--json] <version>

check  Report package.json dependency declarations under <dir> that violate <range>.
       Scans nested package.json files, skipping node_modules and .git.
       Checks dependencies, devDependencies, optionalDependencies, and peerDependencies.
       Ranges can be comparators, caret or tilde, x-ranges (1.x, 1.2.*),
       hyphen ranges (1.2.3 - 2.3.4), and || unions. Quote a range that contains
       spaces. A declaration violates the range when a version it accepts falls
       outside the range. Git, file, link, and tag specs are violations too.
       --json  Print one JSON report on stdout instead of text lines.
       --min-version  Also require this version, intersecting the policy with >=version.

bump   Rewrite the version field of package.json files under <dir>.
       Skips node_modules, .git, and files with no version field.
       --dry-run  Print the rewrites without writing files.
       --preid    Prerelease identifier. Only valid when the release is prerelease.

outdated  Compare dependency ranges under <dir> with a JSON object of latest
          versions. Prints major, minor, patch, or prerelease drift for ranges
          that do not accept the latest version. --json prints one JSON report.

sort   Read versions from stdin, or from a file, one per line, and print them
       in semver order. Blank lines are ignored. Build metadata is only a tie
       break: it never outranks prerelease or core precedence, and numeric
       build ids are compared as ASCII text (+10 before +9).
       --reverse  Highest version first.
       --unique   Drop versions with the same precedence and build metadata.
                  Pass - or omit the file to read stdin.

intersect  Print the versions accepted by both ranges, or "no overlap".
           Exits 1 when the ranges do not overlap.

diff   Compare two versions and print major, minor, patch, prerelease, or none.
       Build metadata does not count as a change. --json prints one report.

coerce  Turn a loose version such as v1, 1.2, 1.2.3.4, or "=1.2.3" into
        canonical semver. Exits 1 and prints the reason when it cannot.

Exit status is 0 on success, 1 when check, outdated, or intersect finds a
result, and 2 when the arguments, a version, or a package.json cannot be used.`;

export interface RunOptions {
  out?: (line: string) => void;
  err?: (line: string) => void;
  /** Stdin contents for `sort` when no file is given. */
  input?: string;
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
  if (command === "sort") return runSort(args, out, err, opts.input);
  if (command === "intersect") return runIntersect(args, out, err);
  if (command === "diff") return runDiff(args, out, err);
  if (command === "coerce") return runCoerce(args, out, err);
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

  const { dir, range, json, minVersion } = parsed;
  try {
    const effective = applyMinVersion(range, minVersion);
    const violations = await findViolations(dir, effective);
    if (json) {
      out(formatReport(effective, violations));
      return violations.length === 0 ? 0 : 1;
    }
    if (violations.length === 0) {
      out(`No dependencies violate ${effective}.`);
      return 0;
    }
    for (const violation of violations) out(formatViolation(violation, effective));
    return 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (json) out(JSON.stringify({ ok: false, range, error: message }, null, 2));
    else err(message);
    return 2;
  }
}

function runCoerce(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): number {
  const parsed = parseCoerceArgs(args);
  if (!parsed.ok) {
    if (parsed.json) out(JSON.stringify({ ok: false, error: parsed.message }, null, 2));
    else err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  const result = coerceVersion(parsed.input);
  if (parsed.json) {
    out(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }
  if (result.ok) {
    out(result.version);
    return 0;
  }
  err(`cannot coerce: ${result.reason}`);
  return 1;
}

function parseCoerceArgs(args: string[]): ParsedCoerce | RejectedCheck {
  let json = false;
  const positionals: string[] = [];
  for (const arg of args) {
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg.startsWith("-")) {
      return { ok: false, json, message: `coerce: unknown option ${arg}` };
    }
    positionals.push(arg);
  }
  if (positionals.length !== 1) return { ok: false, json, message: "coerce: expected <version>" };
  return { ok: true, json, input: positionals[0] };
}

interface ParsedCoerce {
  ok: true;
  json: boolean;
  input: string;
}

function runDiff(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): number {
  const parsed = parseDiffArgs(args);
  if (!parsed.ok) {
    if (parsed.json) out(JSON.stringify({ ok: false, error: parsed.message }, null, 2));
    else err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const change = diffVersions(parsed.from, parsed.to);
    if (parsed.json) out(JSON.stringify({ from: parsed.from, to: parsed.to, change }, null, 2));
    else out(change);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (parsed.json) out(JSON.stringify({ ok: false, error: message }, null, 2));
    else err(message);
    return 2;
  }
}

function parseDiffArgs(args: string[]): ParsedDiff | RejectedCheck {
  let json = false;
  const positionals: string[] = [];
  for (const arg of args) {
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json, message: `diff: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 2) return { ok: false, json, message: "diff: expected <version> <version>" };
  return { ok: true, json, from: positionals[0], to: positionals[1] };
}

interface ParsedDiff {
  ok: true;
  json: boolean;
  from: string;
  to: string;
}

function applyMinVersion(range: string, minVersion?: string): string {
  if (!minVersion) return range;
  const overlap = intersectRanges(range, `>=${minVersion}`);
  if (!overlap) throw new Error(`check: --min-version ${minVersion} does not overlap ${range}`);
  return overlap;
}

function runIntersect(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): number {
  if (args.length !== 2 || args.some((arg) => arg.startsWith("-"))) {
    err(`intersect: expected <range> <range>\n\n${USAGE}`);
    return 2;
  }
  try {
    const overlap = intersectRanges(args[0], args[1]);
    out(overlap ? `overlap: ${overlap}` : "no overlap");
    return overlap ? 0 : 1;
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

interface ParsedCheck {
  ok: true;
  json: boolean;
  dir: string;
  range: string;
  minVersion?: string;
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

async function runSort(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
  input: string | undefined,
): Promise<number> {
  const parsed = parseSortArgs(args);
  if (!parsed.ok) {
    err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const text = parsed.file === undefined ? (input ?? await readStdin()) : await readFile(parsed.file, "utf8");
    for (const version of sortVersions(text, { reverse: parsed.reverse, unique: parsed.unique })) out(version);
    return 0;
  } catch (error) {
    const nodeError = error as NodeJS.ErrnoException;
    if (nodeError.code === "ENOENT" && parsed.file) err(`cannot read ${parsed.file}: ${nodeError.message}`);
    else err(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function parseSortArgs(args: string[]): ParsedSort | RejectedCheck {
  let reverse = false;
  let unique = false;
  const positionals: string[] = [];
  for (const arg of args) {
    if (arg === "--reverse") {
      reverse = true;
      continue;
    }
    if (arg === "--unique") {
      unique = true;
      continue;
    }
    if (arg === "-") {
      positionals.push(arg);
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json: false, message: `sort: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length > 1) return { ok: false, json: false, message: "sort: expected at most one file" };
  const file = positionals[0];
  return { ok: true, reverse, unique, file: file === undefined || file === "-" ? undefined : file };
}

interface ParsedSort {
  ok: true;
  reverse: boolean;
  unique: boolean;
  file?: string;
}

function parseCheckArgs(args: string[]): ParsedCheck | RejectedCheck {
  let json = false;
  let minVersion: string | undefined;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--min-version" || arg.startsWith("--min-version=")) {
      const value = arg === "--min-version" ? args[++i] : arg.slice("--min-version=".length);
      if (!value || value.startsWith("-")) {
        return { ok: false, json, message: "check: --min-version requires a version" };
      }
      if (!parse(value)) return { ok: false, json, message: `check: invalid semver: ${value}` };
      minVersion = value.trim();
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json, message: `check: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 2) {
    return { ok: false, json, message: "check: expected <dir> <range>" };
  }
  return { ok: true, json, dir: positionals[0], range: positionals[1], minVersion };
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {});
}

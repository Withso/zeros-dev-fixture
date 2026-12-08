import { findViolations, formatReport, formatViolation } from "./check.ts";
import { findDuplicates, formatDedupeReport, formatDuplicate } from "./dedupe.ts";
import { findOutdated, formatOutdatedReport, formatOutdatedTable } from "./outdated.ts";
import { findSuggestions, formatSuggestReport, formatSuggestion, writeSuggestions } from "./suggest.ts";

const USAGE = `Usage: r9-semver check [--json] <dir> <range>
       r9-semver outdated [--json] <dir> <versions.json>
       r9-semver suggest [--json] [--write] <dir> <range> <versions.json>
       r9-semver dedupe [--json] <dir>

check  Report package.json dependency declarations under <dir> that violate <range>.
       Scans nested package.json files, skipping node_modules and .git.
       Checks dependencies, devDependencies, optionalDependencies, and peerDependencies.
       A declaration violates the range when it can select a version outside it.
       Git, file, link, and tag specs are violations too. Quote a range that contains spaces.
       --json  Print one JSON report on stdout instead of text lines.

outdated  Compare each dependency under <dir> with a JSON object mapping a package
          name to the versions available for it, such as { "lodash": ["1.2.3", "1.5.0"] }.
          The highest version is latest. Prints a table of major, minor, patch, or
          prerelease drift when the declared range does not accept that latest.
          Packages missing from the file, and specs that are not semver ranges, are skipped.
          --json prints one JSON report.

suggest   For each dependency that violates <range>, or does not accept the newest
          available version inside the major it already allows, propose the narrowest
          ^, ~, or exact range that admits that version. A higher major is not introduced.
          --write updates those package.json entries. --json prints one JSON report.

dedupe    Find a dependency declared with different ranges under <dir>.
          Prints the intersection of those ranges, or conflict when no version
          satisfies every declaration. Identical ranges are not reported.
          --json prints one JSON report.

Exit status is 0 when every dependency is inside the range, 1 when any violate it,
a newer version is available, suggest proposes a change, or dedupe finds different
ranges, and 2 when the arguments, the range, or a package.json cannot be used.`;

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
  if (command === "outdated") return runOutdated(args, out, err);
  if (command === "suggest") return runSuggest(args, out, err);
  if (command === "dedupe") return runDedupe(args, out, err);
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
    const rows = await findOutdated(parsed.dir, parsed.versionsFile);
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
    return { ok: false, json, message: "outdated: expected <dir> <versions.json>" };
  }
  return { ok: true, json, dir: positionals[0], versionsFile: positionals[1] };
}

async function runSuggest(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const parsed = parseSuggestArgs(args);
  if (!parsed.ok) {
    if (parsed.json) out(JSON.stringify({ ok: false, error: parsed.message }, null, 2));
    else err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const suggestions = await findSuggestions(parsed.dir, parsed.range, parsed.versionsFile);
    if (parsed.write) await writeSuggestions(parsed.dir, suggestions);
    if (parsed.json) {
      out(formatSuggestReport(suggestions));
      return suggestions.length === 0 ? 0 : 1;
    }
    if (suggestions.length === 0) {
      out("No suggestions.");
      return 0;
    }
    for (const suggestion of suggestions) out(formatSuggestion(suggestion));
    return 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (parsed.json) out(JSON.stringify({ ok: false, range: parsed.range, error: message }, null, 2));
    else err(message);
    return 2;
  }
}

function parseSuggestArgs(args: string[]): ParsedSuggest | RejectedCheck {
  let json = false;
  let write = false;
  const positionals: string[] = [];
  for (const arg of args) {
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--write") {
      write = true;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json, message: `suggest: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 3) {
    return { ok: false, json, message: "suggest: expected <dir> <range> <versions.json>" };
  }
  return { ok: true, json, write, dir: positionals[0], range: positionals[1], versionsFile: positionals[2] };
}

async function runDedupe(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const parsed = parseDedupeArgs(args);
  if (!parsed.ok) {
    if (parsed.json) out(JSON.stringify({ ok: false, error: parsed.message }, null, 2));
    else err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const duplicates = await findDuplicates(parsed.dir);
    if (parsed.json) {
      out(formatDedupeReport(duplicates));
      return duplicates.length === 0 ? 0 : 1;
    }
    if (duplicates.length === 0) {
      out("No duplicate dependency ranges.");
      return 0;
    }
    for (const duplicate of duplicates) {
      for (const line of formatDuplicate(duplicate)) out(line);
    }
    return 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (parsed.json) out(JSON.stringify({ ok: false, error: message }, null, 2));
    else err(message);
    return 2;
  }
}

function parseDedupeArgs(args: string[]): ParsedDedupe | RejectedCheck {
  let json = false;
  const positionals: string[] = [];
  for (const arg of args) {
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json, message: `dedupe: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 1) {
    return { ok: false, json, message: "dedupe: expected <dir>" };
  }
  return { ok: true, json, dir: positionals[0] };
}

interface ParsedDedupe {
  ok: true;
  json: boolean;
  dir: string;
}

interface ParsedSuggest {
  ok: true;
  json: boolean;
  write: boolean;
  dir: string;
  range: string;
  versionsFile: string;
}

interface ParsedOutdated {
  ok: true;
  json: boolean;
  dir: string;
  versionsFile: string;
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

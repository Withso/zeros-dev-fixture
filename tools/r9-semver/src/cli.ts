import { findViolations, formatReport, formatViolation, type Violation } from "./check.ts";
import { findDuplicates, formatDedupeReport, formatDuplicate, type Duplicate } from "./dedupe.ts";
import { findLicenses, formatLicense, formatLicensesReport } from "./licenses.ts";
import { findOutdated, formatOutdatedReport, formatOutdatedTable, type Outdated } from "./outdated.ts";
import { formatPin, pinRanges } from "./pin.ts";
import { emitReport, summaryLine, type ReportFormat } from "./report.ts";
import {
  findSuggestions,
  formatSuggestReport,
  formatSuggestion,
  writeSuggestions,
  type SuggestReason,
  type Suggestion,
} from "./suggest.ts";
import { explainDependency, formatExplanation, formatWhyReport } from "./why.ts";

const USAGE = `Usage: r9-semver check [--json] [--format table|markdown] <dir> <range>
       r9-semver outdated [--json] [--format table|markdown] <dir> <versions.json>
       r9-semver suggest [--json] [--write] [--format table|markdown] <dir> <range> <versions.json>
       r9-semver dedupe [--json] [--format table|markdown] <dir>
       r9-semver why [--json] <dir> <name> <versions.json>
       r9-semver pin [--dry-run] <dir> <versions.json>
       r9-semver licenses [--json] [--deny <license>] <dir> <licenses.json>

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

why       Explain one dependency: which manifests declare it, which ranges apply,
          and which versions from <versions.json> satisfy every one of those ranges.
          --json prints one JSON report.

pin       Rewrite dependency ranges under <dir> to the highest exact version from
          <versions.json> that each range already accepts. Specs that are not semver
          ranges, and packages missing from the file, are left unchanged.
          --dry-run prints a unified diff and does not write.

licenses  List each dependency under <dir> with its license from <licenses.json>.
          The file is a JSON object of package name to an SPDX license.
          --deny flags that license id, including inside an OR or AND expression.
          Repeat --deny, or separate ids with commas. --json prints one report.

--format table|markdown  Print an aligned table or a Markdown table, then a summary
                         line with counts. Not valid together with --json.

Exit status is 0 when every dependency is inside the range, 1 when any violate it,
a newer version is available, suggest proposes a change, dedupe finds different
ranges, why finds no version that satisfies every range, or licenses finds a
denied license, and 2 when the arguments, the range, or a package.json cannot
be used.`;

export interface RunOptions {
  out?: (line: string) => void;
  err?: (line: string) => void;
}

const CHECK_HEADERS = ["Package", "Spec", "Reason", "Field", "File"];
const OUTDATED_HEADERS = ["Package", "Range", "Latest", "Drift", "Field", "File"];
const SUGGEST_HEADERS = ["Package", "From", "To", "Latest", "Reason", "Field", "File"];
const DEDUPE_HEADERS = ["Package", "Status", "Intersection", "Range", "Field", "File"];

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
  if (command === "why") return runWhy(args, out, err);
  if (command === "pin") return runPin(args, out, err);
  if (command === "licenses") return runLicenses(args, out, err);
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

  const { dir, range, json, format } = parsed;
  try {
    const violations = await findViolations(dir, range);
    if (json) {
      out(formatReport(range, violations));
      return violations.length === 0 ? 0 : 1;
    }
    if (format) {
      emitReport(
        out,
        format,
        CHECK_HEADERS,
        checkRows(violations, range),
        checkSummary(violations),
        `No dependencies violate ${range}.`,
      );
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

function checkRows(violations: readonly Violation[], range: string): string[][] {
  return violations.map((violation) => [
    violation.name,
    violation.spec,
    violation.reason === "not-semver" ? "is not a semver range" : `does not satisfy ${range}`,
    violation.field,
    violation.file,
  ]);
}

function checkSummary(violations: readonly Violation[]): string {
  const outside = violations.filter((violation) => violation.reason === "outside").length;
  return summaryLine(violations.length, "violation", "violations", [
    ["outside", outside],
    ["not semver", violations.length - outside],
  ]);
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
    if (parsed.format) {
      emitReport(
        out,
        parsed.format,
        OUTDATED_HEADERS,
        outdatedRows(rows),
        outdatedSummary(rows),
        "No outdated dependencies.",
      );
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

function outdatedRows(rows: readonly Outdated[]): string[][] {
  return rows.map((row) => [row.name, row.range, row.latest, row.drift, row.field, row.file]);
}

function outdatedSummary(rows: readonly Outdated[]): string {
  const count = (drift: Outdated["drift"]) => rows.filter((row) => row.drift === drift).length;
  return summaryLine(rows.length, "outdated dependency", "outdated dependencies", [
    ["major", count("major")],
    ["minor", count("minor")],
    ["patch", count("patch")],
    ["prerelease", count("prerelease")],
  ]);
}

function parseOutdatedArgs(args: string[]): ParsedOutdated | RejectedCheck {
  const parsed = parseFlags("outdated", args);
  if (!parsed.ok) return parsed;
  if (parsed.positionals.length !== 2) {
    return { ok: false, json: parsed.json, message: "outdated: expected <dir> <versions.json>" };
  }
  return {
    ok: true,
    json: parsed.json,
    format: parsed.format,
    dir: parsed.positionals[0],
    versionsFile: parsed.positionals[1],
  };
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
    if (parsed.format) {
      emitReport(
        out,
        parsed.format,
        SUGGEST_HEADERS,
        suggestRows(suggestions),
        suggestSummary(suggestions),
        "No suggestions.",
      );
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

function suggestRows(suggestions: readonly Suggestion[]): string[][] {
  return suggestions.map((suggestion) => [
    suggestion.name,
    suggestion.from,
    suggestion.to,
    suggestion.latest,
    suggestion.reason,
    suggestion.field,
    suggestion.file,
  ]);
}

function suggestSummary(suggestions: readonly Suggestion[]): string {
  const count = (reason: SuggestReason) => suggestions.filter((suggestion) => suggestion.reason === reason).length;
  return summaryLine(suggestions.length, "suggestion", "suggestions", [
    ["violation", count("violation")],
    ["outdated", count("outdated")],
    ["both", count("both")],
  ]);
}

function parseSuggestArgs(args: string[]): ParsedSuggest | RejectedCheck {
  const parsed = parseFlags("suggest", args, { write: true });
  if (!parsed.ok) return parsed;
  if (parsed.positionals.length !== 3) {
    return { ok: false, json: parsed.json, message: "suggest: expected <dir> <range> <versions.json>" };
  }
  return {
    ok: true,
    json: parsed.json,
    format: parsed.format,
    write: parsed.write,
    dir: parsed.positionals[0],
    range: parsed.positionals[1],
    versionsFile: parsed.positionals[2],
  };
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
    if (parsed.format) {
      emitReport(
        out,
        parsed.format,
        DEDUPE_HEADERS,
        dedupeRows(duplicates),
        dedupeSummary(duplicates),
        "No duplicate dependency ranges.",
      );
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

function dedupeRows(duplicates: readonly Duplicate[]): string[][] {
  const rows: string[][] = [];
  for (const duplicate of duplicates) {
    for (const declaration of duplicate.declarations) {
      rows.push([
        duplicate.name,
        duplicate.status,
        duplicate.intersection ?? "-",
        declaration.range,
        declaration.field,
        declaration.file,
      ]);
    }
  }
  return rows;
}

function dedupeSummary(duplicates: readonly Duplicate[]): string {
  const overlap = duplicates.filter((duplicate) => duplicate.status === "overlap").length;
  return summaryLine(duplicates.length, "duplicate", "duplicates", [
    ["overlap", overlap],
    ["conflict", duplicates.length - overlap],
  ]);
}

async function runWhy(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const parsed = parseWhyArgs(args);
  if (!parsed.ok) {
    if (parsed.json) out(JSON.stringify({ ok: false, error: parsed.message }, null, 2));
    else err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const explanation = await explainDependency(parsed.dir, parsed.name, parsed.versionsFile);
    if (parsed.json) out(formatWhyReport(explanation));
    else for (const line of formatExplanation(explanation)) out(line);
    return explanation.satisfies.length > 0 ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (parsed.json) out(JSON.stringify({ ok: false, error: message }, null, 2));
    else err(message);
    return 2;
  }
}

function parseWhyArgs(args: string[]): ParsedWhy | RejectedCheck {
  let json = false;
  const positionals: string[] = [];
  for (const arg of args) {
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json, message: `why: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 3) {
    return { ok: false, json, message: "why: expected <dir> <name> <versions.json>" };
  }
  return { ok: true, json, dir: positionals[0], name: positionals[1], versionsFile: positionals[2] };
}

interface ParsedWhy {
  ok: true;
  json: boolean;
  dir: string;
  name: string;
  versionsFile: string;
}

async function runPin(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const parsed = parsePinArgs(args);
  if (!parsed.ok) {
    err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const plan = await pinRanges(parsed.dir, parsed.versionsFile, parsed.dryRun);
    if (plan.pins.length === 0) {
      out("No ranges to pin.");
      return 0;
    }
    if (parsed.dryRun) {
      for (const diff of plan.diffs) out(diff.trimEnd());
      return 0;
    }
    for (const pin of plan.pins) out(formatPin(pin));
    return 0;
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

function parsePinArgs(args: string[]): ParsedPin | RejectedCheck {
  let dryRun = false;
  const positionals: string[] = [];
  for (const arg of args) {
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json: false, message: `pin: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 2) {
    return { ok: false, json: false, message: "pin: expected <dir> <versions.json>" };
  }
  return { ok: true, dryRun, dir: positionals[0], versionsFile: positionals[1] };
}

interface ParsedPin {
  ok: true;
  dryRun: boolean;
  dir: string;
  versionsFile: string;
}

async function runLicenses(
  args: string[],
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const parsed = parseLicensesArgs(args);
  if (!parsed.ok) {
    if (parsed.json) out(JSON.stringify({ ok: false, error: parsed.message }, null, 2));
    else err(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const rows = await findLicenses(parsed.dir, parsed.licensesFile, parsed.deny);
    if (parsed.json) {
      out(formatLicensesReport(rows, parsed.deny));
      return rows.some((row) => row.status === "denied") ? 1 : 0;
    }
    if (rows.length === 0) {
      out("No dependencies.");
      return 0;
    }
    for (const row of rows) out(formatLicense(row));
    return rows.some((row) => row.status === "denied") ? 1 : 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (parsed.json) out(JSON.stringify({ ok: false, error: message }, null, 2));
    else err(message);
    return 2;
  }
}

function parseLicensesArgs(args: string[]): ParsedLicenses | RejectedCheck {
  let json = false;
  const deny: string[] = [];
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--deny" || arg.startsWith("--deny=")) {
      const value = arg === "--deny" ? args[++i] : arg.slice("--deny=".length);
      if (!value || value.startsWith("-")) {
        return { ok: false, json, message: "licenses: --deny requires a license" };
      }
      let added = false;
      for (const part of value.split(",")) {
        const license = part.trim();
        if (!license) continue;
        if (!deny.includes(license)) deny.push(license);
        added = true;
      }
      if (!added) return { ok: false, json, message: "licenses: --deny requires a license" };
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json, message: `licenses: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (positionals.length !== 2) {
    return { ok: false, json, message: "licenses: expected <dir> <licenses.json>" };
  }
  return { ok: true, json, deny, dir: positionals[0], licensesFile: positionals[1] };
}

interface ParsedLicenses {
  ok: true;
  json: boolean;
  deny: string[];
  dir: string;
  licensesFile: string;
}

function parseDedupeArgs(args: string[]): ParsedDedupe | RejectedCheck {
  const parsed = parseFlags("dedupe", args);
  if (!parsed.ok) return parsed;
  if (parsed.positionals.length !== 1) {
    return { ok: false, json: parsed.json, message: "dedupe: expected <dir>" };
  }
  return { ok: true, json: parsed.json, format: parsed.format, dir: parsed.positionals[0] };
}

interface ParsedDedupe {
  ok: true;
  json: boolean;
  format?: ReportFormat;
  dir: string;
}

interface ParsedSuggest {
  ok: true;
  json: boolean;
  format?: ReportFormat;
  write: boolean;
  dir: string;
  range: string;
  versionsFile: string;
}

interface ParsedOutdated {
  ok: true;
  json: boolean;
  format?: ReportFormat;
  dir: string;
  versionsFile: string;
}

interface ParsedCheck {
  ok: true;
  json: boolean;
  format?: ReportFormat;
  dir: string;
  range: string;
}

interface RejectedCheck {
  ok: false;
  json: boolean;
  message: string;
}

interface ParsedFlags {
  ok: true;
  json: boolean;
  format?: ReportFormat;
  write: boolean;
  positionals: string[];
}

function parseCheckArgs(args: string[]): ParsedCheck | RejectedCheck {
  const parsed = parseFlags("check", args);
  if (!parsed.ok) return parsed;
  if (parsed.positionals.length !== 2) {
    return { ok: false, json: parsed.json, message: "check: expected <dir> <range>" };
  }
  return { ok: true, json: parsed.json, format: parsed.format, dir: parsed.positionals[0], range: parsed.positionals[1] };
}

function parseFlags(command: string, args: string[], options: { write?: boolean } = {}): ParsedFlags | RejectedCheck {
  let json = false;
  let write = false;
  let format: ReportFormat | undefined;
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--write") {
      if (!options.write) return { ok: false, json, message: `${command}: unknown option --write` };
      write = true;
      continue;
    }
    const formatted = readFormatFlag(command, arg, args[i + 1]);
    if (formatted.kind === "error") return { ok: false, json, message: formatted.message };
    if (formatted.kind === "format") {
      if (format) return { ok: false, json, message: `${command}: --format was given more than once` };
      format = formatted.format;
      if (formatted.takeNext) i++;
      continue;
    }
    if (arg.startsWith("-")) return { ok: false, json, message: `${command}: unknown option ${arg}` };
    positionals.push(arg);
  }
  if (json && format) {
    return { ok: false, json, message: `${command}: --json cannot be combined with --format` };
  }
  return { ok: true, json, format, write, positionals };
}

function readFormatFlag(
  command: string,
  arg: string,
  next: string | undefined,
): { kind: "no" } | { kind: "format"; format: ReportFormat; takeNext: boolean } | { kind: "error"; message: string } {
  let value: string | undefined;
  let takeNext = false;
  if (arg === "--format") {
    value = next;
    takeNext = true;
    if (value === undefined || value.startsWith("-")) {
      return { kind: "error", message: `${command}: --format requires table or markdown` };
    }
  } else if (arg.startsWith("--format=")) {
    value = arg.slice("--format=".length);
    if (!value) return { kind: "error", message: `${command}: --format requires table or markdown` };
  } else {
    return { kind: "no" };
  }
  if (value !== "table" && value !== "markdown") {
    return { kind: "error", message: `${command}: invalid format: ${value}` };
  }
  return { kind: "format", format: value, takeNext };
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2));
}

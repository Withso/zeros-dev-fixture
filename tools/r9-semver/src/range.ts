import { compare } from "./compare.ts";
import { format, parse, type SemVer } from "./version.ts";

type Operator = ">" | ">=" | "<" | "<=" | "=";

type Comparator =
  | { readonly op: "any" }
  | { readonly op: Operator; readonly version: SemVer };

const PART =
  /^([0-9]+|x|X|\*)(?:\.([0-9]+|x|X|\*))?(?:\.([0-9]+|x|X|\*))?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const OPERATORS = [">=", "<=", ">", "<", "=", "^", "~"] as const;

function fail(token: string): never {
  throw new Error(`invalid range: ${token}`);
}

function wild(part: string | undefined): boolean {
  return part === "x" || part === "X" || part === "*";
}

function component(part: string, token: string): number {
  if (!/^(?:0|[1-9]\d*)$/.test(part)) fail(token);
  const value = Number(part);
  if (!Number.isSafeInteger(value)) fail(token);
  return value;
}

function next(value: number, token: string): number {
  const bumped = value + 1;
  if (!Number.isSafeInteger(bumped)) fail(token);
  return bumped;
}

function semver(
  major: number,
  minor: number,
  patch: number,
  prerelease: readonly (string | number)[] = [],
): SemVer {
  return { major, minor, patch, prerelease, build: [] };
}

function withPre(
  major: number,
  minor: number,
  patch: number,
  prerelease: string | undefined,
  token: string,
): SemVer {
  if (!prerelease) return semver(major, minor, patch);
  const parsed = parse(`${major}.${minor}.${patch}-${prerelease}`);
  if (!parsed) fail(token);
  return parsed;
}

/** `>=lower <upper`. The upper prerelease keeps the next release's prereleases out. */
function atLeastBelow(lower: SemVer, upper: SemVer): Comparator[] {
  return [
    { op: ">=", version: lower },
    { op: "<", version: upper },
  ];
}

function splitOp(token: string): { op?: (typeof OPERATORS)[number]; rest: string } {
  for (const op of OPERATORS) {
    if (token.startsWith(op)) return { op, rest: token.slice(op.length) };
  }
  return { rest: token };
}

function stripV(body: string): string {
  return body.startsWith("v") && /[0-9]/.test(body.charAt(1)) ? body.slice(1) : body;
}

function expand(token: string): Comparator[] {
  const { op, rest } = splitOp(token);
  const match = PART.exec(stripV(rest));
  if (!match) fail(token);

  const major = match[1];
  const minor = match[2];
  const patch = match[3];
  const prerelease = match[4];

  if (wild(major)) {
    if ((minor !== undefined && !wild(minor)) || (patch !== undefined && !wild(patch)) || prerelease) {
      fail(token);
    }
    if (op === ">" || op === ">=" || op === "<" || op === "<=") fail(token);
    return [{ op: "any" }];
  }
  if (wild(minor) && patch !== undefined && !wild(patch)) fail(token);

  if (op === "^") return caret(token, major, minor, patch, prerelease);
  if (op === "~") return tilde(token, major, minor, patch, prerelease);
  if (op === ">" || op === ">=" || op === "<" || op === "<=") {
    if (minor === undefined || patch === undefined || wild(minor) || wild(patch)) fail(token);
    return [{
      op,
      version: withPre(component(major, token), component(minor, token), component(patch, token), prerelease, token),
    }];
  }
  return partial(token, major, minor, patch, prerelease);
}

function partial(
  token: string,
  major: string,
  minor: string | undefined,
  patch: string | undefined,
  prerelease: string | undefined,
): Comparator[] {
  const M = component(major, token);
  if (minor === undefined || wild(minor)) {
    if (prerelease) fail(token);
    return atLeastBelow(semver(M, 0, 0), semver(next(M, token), 0, 0, [0]));
  }
  const m = component(minor, token);
  if (patch === undefined || wild(patch)) {
    if (prerelease) fail(token);
    return atLeastBelow(semver(M, m, 0), semver(M, next(m, token), 0, [0]));
  }
  return [{
    op: "=",
    version: withPre(M, m, component(patch, token), prerelease, token),
  }];
}

/**
 * Caret keeps the left-most non-zero component stable.
 * `^1.2` is `>=1.2.0 <2.0.0`, `^0.2.3` is `>=0.2.3 <0.3.0`, and `^0.0.3` is `>=0.0.3 <0.0.4`.
 */
function caret(
  token: string,
  major: string,
  minor: string | undefined,
  patch: string | undefined,
  prerelease: string | undefined,
): Comparator[] {
  const M = component(major, token);
  if (minor === undefined || wild(minor)) {
    if (prerelease) fail(token);
    return atLeastBelow(semver(M, 0, 0), semver(next(M, token), 0, 0, [0]));
  }
  const m = component(minor, token);
  if (patch === undefined || wild(patch)) {
    if (prerelease) fail(token);
    if (M === 0) return atLeastBelow(semver(0, m, 0), semver(0, next(m, token), 0, [0]));
    return atLeastBelow(semver(M, m, 0), semver(next(M, token), 0, 0, [0]));
  }
  const p = component(patch, token);
  const lower = withPre(M, m, p, prerelease, token);
  const upper = M === 0
    ? (m === 0 ? semver(0, 0, next(p, token), [0]) : semver(0, next(m, token), 0, [0]))
    : semver(next(M, token), 0, 0, [0]);
  return atLeastBelow(lower, upper);
}

/** Tilde keeps the minor stable when a minor is present. `~1.2.3` is `>=1.2.3 <1.3.0`. */
function tilde(
  token: string,
  major: string,
  minor: string | undefined,
  patch: string | undefined,
  prerelease: string | undefined,
): Comparator[] {
  const M = component(major, token);
  if (minor === undefined || wild(minor)) {
    if (prerelease) fail(token);
    return atLeastBelow(semver(M, 0, 0), semver(next(M, token), 0, 0, [0]));
  }
  const m = component(minor, token);
  if (patch === undefined || wild(patch)) {
    if (prerelease) fail(token);
    return atLeastBelow(semver(M, m, 0), semver(M, next(m, token), 0, [0]));
  }
  return atLeastBelow(
    withPre(M, m, component(patch, token), prerelease, token),
    semver(M, next(m, token), 0, [0]),
  );
}

interface Endpoint {
  major: string;
  minor?: string;
  patch?: string;
  prerelease?: string;
}

function parseEndpoint(token: string, range: string): Endpoint {
  const match = PART.exec(stripV(token));
  if (!match) fail(range);
  const endpoint = { major: match[1], minor: match[2], patch: match[3], prerelease: match[4] };
  const partialEndpoint = wild(endpoint.major) ||
    endpoint.minor === undefined ||
    wild(endpoint.minor) ||
    endpoint.patch === undefined ||
    wild(endpoint.patch);
  if (endpoint.prerelease && partialEndpoint) fail(range);
  return endpoint;
}

/** `1.2.3 - 2.3.4` is `>=1.2.3 <=2.3.4`. A partial end includes the whole component. */
function expandHyphen(from: string, to: string, range: string): Comparator[] {
  const start = parseEndpoint(from, range);
  const end = parseEndpoint(to, range);
  const comparators: Comparator[] = [];
  const lower = hyphenLower(start, range);
  const upper = hyphenUpper(end, range);
  if (lower) comparators.push({ op: ">=", version: lower });
  if (upper) comparators.push(upper);
  return comparators.length > 0 ? comparators : [{ op: "any" }];
}

function hyphenLower(endpoint: Endpoint, range: string): SemVer | null {
  if (wild(endpoint.major)) return null;
  const major = component(endpoint.major, range);
  if (endpoint.minor === undefined || wild(endpoint.minor)) return semver(major, 0, 0);
  const minor = component(endpoint.minor, range);
  if (endpoint.patch === undefined || wild(endpoint.patch)) return semver(major, minor, 0);
  return withPre(major, minor, component(endpoint.patch, range), endpoint.prerelease, range);
}

function hyphenUpper(endpoint: Endpoint, range: string): Comparator | null {
  if (wild(endpoint.major)) return null;
  const major = component(endpoint.major, range);
  if (endpoint.minor === undefined || wild(endpoint.minor)) {
    return { op: "<", version: semver(next(major, range), 0, 0, [0]) };
  }
  const minor = component(endpoint.minor, range);
  if (endpoint.patch === undefined || wild(endpoint.patch)) {
    return { op: "<", version: semver(major, next(minor, range), 0, [0]) };
  }
  return {
    op: "<=",
    version: withPre(major, minor, component(endpoint.patch, range), endpoint.prerelease, range),
  };
}

function compileSet(body: string, range: string): Comparator[] {
  const raw = body.split(/\s+/);
  const comparators: Comparator[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (/^(>=|<=|>|<|=|\^|~)$/.test(raw[i])) {
      const following = raw[i + 1];
      if (!following) fail(range);
      comparators.push(...expand(raw[i] + following));
      i++;
      continue;
    }
    if (raw[i + 1] === "-" && raw[i + 2]) {
      comparators.push(...expandHyphen(raw[i], raw[i + 2], range));
      i += 2;
      continue;
    }
    if (raw[i] === "-") fail(range);
    comparators.push(...expand(raw[i]));
  }
  return comparators;
}

function compile(range: string): Comparator[][] {
  if (typeof range !== "string" || range.trim() === "") fail("empty");
  return range.split("||").map((set) => {
    const body = set.trim();
    if (!body) fail(range);
    return compileSet(body, range);
  });
}

function matchesComparator(comparator: Comparator, current: SemVer): boolean {
  if (comparator.op === "any") return true;
  const order = compare(current, comparator.version);
  switch (comparator.op) {
    case "=":
      return order === 0;
    case ">":
      return order > 0;
    case ">=":
      return order >= 0;
    case "<":
      return order < 0;
    case "<=":
      return order <= 0;
  }
}

function matchesSet(set: readonly Comparator[], current: SemVer): boolean {
  for (const comparator of set) {
    if (!matchesComparator(comparator, current)) return false;
  }
  if (current.prerelease.length === 0) return true;
  // A prerelease matches only a comparator that names the same major.minor.patch.
  return set.some((comparator) =>
    comparator.op !== "any" &&
    comparator.version.prerelease.length > 0 &&
    comparator.version.major === current.major &&
    comparator.version.minor === current.minor &&
    comparator.version.patch === current.patch
  );
}

/**
 * Whether `version` satisfies a range.
 * `^1.2` is `>=1.2.0 <2.0.0` and `~1.2.3` is `>=1.2.3 <1.3.0`.
 * A prerelease stays outside the range unless the range names that major.minor.patch,
 * so `2.0.0-rc.1` does not satisfy `^1.2`.
 */
export function satisfies(version: string | SemVer, range: string): boolean {
  const current = typeof version === "string" ? parse(version) : version;
  if (!current || typeof current.major !== "number") return false;
  return compile(range).some((set) => matchesSet(set, current));
}

interface Bound {
  inclusive: boolean;
  version: SemVer;
}

function isAny(set: readonly Comparator[]): boolean {
  return set.length === 1 && set[0].op === "any";
}

function sameTuple(a: SemVer, b: SemVer): boolean {
  return a.major === b.major && a.minor === b.minor && a.patch === b.patch;
}

function boundPair(set: readonly Comparator[]): { lower: Bound | null; upper: Bound | null } {
  let lower: Bound | null = null;
  let upper: Bound | null = null;
  for (const comparator of set) {
    if (comparator.op === "any" || comparator.op === "=") continue;
    if (comparator.op === ">" || comparator.op === ">=") {
      const next = { inclusive: comparator.op === ">=", version: comparator.version };
      lower = lower ? tighterLower(lower, next) : next;
    } else {
      const next = { inclusive: comparator.op === "<=", version: comparator.version };
      upper = upper ? tighterUpper(upper, next) : next;
    }
  }
  return { lower, upper };
}

function tighterLower(a: Bound, b: Bound): Bound {
  const order = compare(a.version, b.version);
  if (order !== 0) return order > 0 ? a : b;
  return a.inclusive ? b : a;
}

function tighterUpper(a: Bound, b: Bound): Bound {
  const order = compare(a.version, b.version);
  if (order !== 0) return order < 0 ? a : b;
  return a.inclusive ? b : a;
}

/** Prerelease versions a clause actually accepts, used when comparing upper bounds. */
function admittedProbes(set: readonly Comparator[]): SemVer[] {
  const seen = new Set<string>();
  const probes: SemVer[] = [];
  const add = (candidate: SemVer) => {
    if (!matchesSet(set, candidate)) return;
    const key = format(candidate);
    if (seen.has(key)) return;
    seen.add(key);
    probes.push(candidate);
  };
  for (const comparator of set) {
    if (comparator.op === "any" || comparator.version.prerelease.length === 0) continue;
    const { major, minor, patch, prerelease } = comparator.version;
    add(comparator.version);
    add(semver(major, minor, patch, [...prerelease, 0]));
    if (comparator.op === "<" || comparator.op === "<=") add(semver(major, minor, patch, [0]));
  }
  return probes;
}

function isEmpty(set: readonly Comparator[]): boolean {
  if (isAny(set)) return false;
  const equals = set.filter((comparator) => comparator.op === "=");
  if (equals.length > 0) {
    const first = equals[0];
    if (first.op !== "=") return false;
    if (equals.some((comparator) => comparator.op === "=" && compare(comparator.version, first.version) !== 0)) {
      return true;
    }
    return !matchesSet(set, first.version);
  }
  const { lower, upper } = boundPair(set);
  if (!lower || !upper) return false;
  const order = compare(lower.version, upper.version);
  if (order > 0) return true;
  return order === 0 && !(lower.inclusive && upper.inclusive);
}

function exactVersion(set: readonly Comparator[]): SemVer | null {
  const equals = set.filter((comparator) => comparator.op === "=");
  if (equals.length > 0) {
    const first = equals[0];
    return first.op === "=" ? first.version : null;
  }
  const { lower, upper } = boundPair(set);
  if (
    lower?.inclusive &&
    upper?.inclusive &&
    compare(lower.version, upper.version) === 0 &&
    admittedProbes(set).length === 0
  ) {
    return lower.version;
  }
  return null;
}

function lowerContained(spec: Bound | null, allowed: Bound | null): boolean {
  if (!allowed) return true;
  if (!spec) return false;
  const order = compare(spec.version, allowed.version);
  if (order > 0) return true;
  if (order < 0) return false;
  return allowed.inclusive || !spec.inclusive;
}

function upperContained(spec: Bound | null, allowed: Bound | null, specSet: readonly Comparator[]): boolean {
  if (!allowed) return true;
  if (!spec) return false;
  const order = compare(spec.version, allowed.version);
  if (order < 0) return true;
  if (order === 0) return allowed.inclusive || !spec.inclusive;
  // `<2.0.0` and `<2.0.0-0` admit the same versions: the gap is only prereleases,
  // and those are excluded unless this clause names that tuple.
  if (!sameTuple(spec.version, allowed.version)) return false;
  if (spec.version.prerelease.length === 0 && spec.inclusive) return false;
  return !admittedProbes(specSet).some((probe) => sameTuple(probe, spec.version));
}

function anyCoveredBy(allowedSet: readonly Comparator[]): boolean {
  if (isAny(allowedSet)) return true;
  if (exactVersion(allowedSet)) return false;
  if (boundPair(allowedSet).upper) return false;
  return matchesSet(allowedSet, semver(0, 0, 0));
}

function clauseSubset(specSet: readonly Comparator[], allowedSet: readonly Comparator[]): boolean {
  if (isEmpty(specSet)) return true;
  if (isAny(specSet)) return anyCoveredBy(allowedSet);
  const exact = exactVersion(specSet);
  if (exact) return matchesSet(allowedSet, exact);
  if (isAny(allowedSet)) return admittedProbes(specSet).length === 0;
  if (exactVersion(allowedSet)) return false;
  const spec = boundPair(specSet);
  const allowed = boundPair(allowedSet);
  if (!lowerContained(spec.lower, allowed.lower)) return false;
  if (!upperContained(spec.upper, allowed.upper, specSet)) return false;
  return admittedProbes(specSet).every((probe) => matchesSet(allowedSet, probe));
}

/**
 * Whether every version `spec` accepts also satisfies `allowed`.
 * `covers("^1.2", "^1.4.0")` is true. `covers("~1.2.3", "^1.2.3")` is false,
 * because the caret can select 1.4.0.
 */
export function covers(allowed: string, spec: string): boolean {
  const policy = compile(allowed);
  const declared = compile(spec);
  return declared.every((specClause) => policy.some((allowedClause) => clauseSubset(specClause, allowedClause)));
}

function clauseMaxMajor(set: readonly Comparator[]): number | null {
  if (isAny(set)) return null;
  const exact = exactVersion(set);
  if (exact) return exact.major;
  const { upper } = boundPair(set);
  if (!upper) return null;
  if (!upper.inclusive && upper.version.minor === 0 && upper.version.patch === 0) {
    return Math.max(0, upper.version.major - 1);
  }
  return upper.version.major;
}

/** Highest major a range can select, or null when a major is unbounded. */
export function maxMajor(range: string): number | null {
  let max: number | null = null;
  for (const set of compile(range)) {
    const clause = clauseMaxMajor(set);
    if (clause === null) return null;
    if (max === null || clause > max) max = clause;
  }
  return max;
}

function clauseFloor(set: readonly Comparator[]): SemVer | null {
  if (isAny(set)) return semver(0, 0, 0);
  const exact = exactVersion(set);
  if (exact) return exact;
  return boundPair(set).lower?.version ?? null;
}

/** Inclusive floor of each `||` clause, when the clause has one. */
export function lowerBounds(range: string): SemVer[] {
  const floors: SemVer[] = [];
  for (const set of compile(range)) {
    const floor = clauseFloor(set);
    if (floor) floors.push(floor);
  }
  return floors;
}

function mergeClauses(left: readonly Comparator[], right: readonly Comparator[]): Comparator[] | null {
  const combined = [...left, ...right];
  if (combined.every((comparator) => comparator.op === "any")) return [{ op: "any" }];
  if (isEmpty(combined)) return null;
  const exact = exactVersion(combined);
  if (exact) return [{ op: "=", version: exact }];
  const { lower, upper } = boundPair(combined);
  const merged: Comparator[] = [];
  if (lower) merged.push({ op: lower.inclusive ? ">=" : ">", version: lower.version });
  if (upper) merged.push({ op: upper.inclusive ? "<=" : "<", version: upper.version });
  return merged.length > 0 ? merged : null;
}

function formatClause(set: readonly Comparator[]): string {
  if (isAny(set)) return "*";
  const exact = exactVersion(set);
  if (exact) return format(exact);
  const { lower, upper } = boundPair(set);
  const parts: string[] = [];
  if (lower) parts.push(`${lower.inclusive ? ">=" : ">"}${format(lower.version)}`);
  if (upper) parts.push(`${upper.inclusive ? "<=" : "<"}${format(upper.version)}`);
  return parts.join(" ");
}

/**
 * Versions accepted by both ranges, written as comparators.
 * Returns null when no version satisfies both.
 * `^1.2` ∩ `~1.5.1` is `>=1.5.1 <1.6.0-0`.
 */
export function intersectRanges(left: string, right: string): string | null {
  const clauses: string[] = [];
  const seen = new Set<string>();
  for (const leftClause of compile(left)) {
    for (const rightClause of compile(right)) {
      const merged = mergeClauses(leftClause, rightClause);
      if (!merged) continue;
      const text = formatClause(merged);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      clauses.push(text);
    }
  }
  return clauses.length === 0 ? null : clauses.join(" || ");
}

export type Drift = "major" | "minor" | "patch" | "prerelease";

const DRIFT_SEVERITY: Record<Drift, number> = {
  prerelease: 0,
  patch: 1,
  minor: 2,
  major: 3,
};

function componentDrift(baseline: SemVer, latest: SemVer): Drift | null {
  if (compare(latest, baseline) <= 0) return null;
  if (latest.major !== baseline.major) return "major";
  if (latest.minor !== baseline.minor) return "minor";
  if (latest.patch !== baseline.patch) return "patch";
  return "prerelease";
}

/** Last release still inside an exclusive upper bound such as `<1.3.0-0`. */
function predecessor(upper: SemVer): SemVer {
  const numericCut = upper.prerelease.length === 0 ||
    (upper.prerelease.length === 1 && upper.prerelease[0] === 0);
  if (!numericCut) return upper;
  if (upper.patch > 0) return semver(upper.major, upper.minor, upper.patch - 1);
  if (upper.minor > 0) return semver(upper.major, upper.minor - 1, 0);
  if (upper.major > 0) return semver(upper.major - 1, 0, 0);
  return semver(0, 0, 0);
}

function clauseDrift(set: readonly Comparator[], latest: SemVer): Drift | null {
  if (isEmpty(set) || isAny(set) || matchesSet(set, latest)) return null;
  const exact = exactVersion(set);
  if (exact) return componentDrift(exact, latest);
  const { lower, upper } = boundPair(set);
  if (upper) {
    const baseline = upper.inclusive ? upper.version : predecessor(upper.version);
    return componentDrift(baseline, latest);
  }
  if (lower) return componentDrift(lower.version, latest);
  return null;
}

/**
 * How far `latest` sits outside `spec`.
 * Returns null when `latest` satisfies the range, or is not newer than it.
 * A `||` union uses the smallest drift among the clauses it misses.
 */
export function versionDrift(spec: string, latest: string | SemVer): Drift | null {
  const version = typeof latest === "string" ? parse(latest) : latest;
  if (!version) throw new Error(`invalid semver: ${String(latest)}`);
  const sets = compile(spec);
  if (sets.some((set) => matchesSet(set, version))) return null;
  let best: Drift | null = null;
  for (const set of sets) {
    const found = clauseDrift(set, version);
    if (found && (best === null || DRIFT_SEVERITY[found] < DRIFT_SEVERITY[best])) best = found;
  }
  return best;
}

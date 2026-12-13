import { compare } from "./compare.ts";
import { format, parse, type SemVer } from "./version.ts";

type Operator = ">" | ">=" | "<" | "<=" | "=";

type Comparator =
  | { readonly op: "any" }
  | { readonly op: Operator; readonly version: SemVer };

const VER =
  /^([0-9]+|x|X|\*)(?:\.([0-9]+|x|X|\*))?(?:\.([0-9]+|x|X|\*))?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

const OPS = [">=", "<=", ">", "<", "=", "^", "~"] as const;

function invalid(token: string): never {
  throw new Error(`invalid range: ${token}`);
}

function isWild(part: string | undefined): boolean {
  return part === "x" || part === "X" || part === "*";
}

function component(part: string, token: string): number {
  if (!/^(?:0|[1-9]\d*)$/.test(part)) invalid(token);
  const value = Number(part);
  if (!Number.isSafeInteger(value)) invalid(token);
  return value;
}

function increment(value: number, token: string): number {
  const bumped = value + 1;
  if (!Number.isSafeInteger(bumped)) invalid(token);
  return bumped;
}

function version(
  major: number,
  minor: number,
  patch: number,
  prerelease: readonly (string | number)[] = [],
): SemVer {
  return { major, minor, patch, prerelease, build: [] };
}

function withPrerelease(
  major: number,
  minor: number,
  patch: number,
  prerelease: string | undefined,
  token: string,
): SemVer {
  if (!prerelease) return version(major, minor, patch);
  const parsed = parse(`${major}.${minor}.${patch}-${prerelease}`);
  if (!parsed) invalid(token);
  return parsed;
}

function bounds(lower: SemVer, upper: SemVer): Comparator[] {
  return [
    { op: ">=", version: lower },
    { op: "<", version: upper },
  ];
}

function splitOperator(token: string): { op?: (typeof OPS)[number]; rest: string } {
  for (const op of OPS) {
    if (token.startsWith(op)) return { op, rest: token.slice(op.length) };
  }
  return { rest: token };
}

/**
 * Caret keeps the left-most non-zero component stable: `^1.2` is
 * `>=1.2.0 <2.0.0`, while `^0.2.3` is `>=0.2.3 <0.3.0`.
 * Tilde keeps the minor stable when a minor is present: `~1.2.3` is
 * `>=1.2.3 <1.3.0`. Upper bounds use a `-0` prerelease so `2.0.0-rc.1`
 * does not fall inside `^1`.
 */
function expand(token: string): Comparator[] {
  const { op, rest } = splitOperator(token);
  const body = rest.startsWith("v") && /[0-9]/.test(rest.charAt(1)) ? rest.slice(1) : rest;
  const match = VER.exec(body);
  if (!match) invalid(token);

  const major = match[1];
  const minor = match[2];
  const patch = match[3];
  const prerelease = match[4];

  if (isWild(major)) {
    if ((minor !== undefined && !isWild(minor)) || (patch !== undefined && !isWild(patch)) || prerelease) {
      invalid(token);
    }
    if (op === ">" || op === ">=" || op === "<" || op === "<=") invalid(token);
    return [{ op: "any" }];
  }
  if (isWild(minor) && patch !== undefined && !isWild(patch)) invalid(token);

  if (op === "^") return expandCaret(token, major, minor, patch, prerelease);
  if (op === "~") return expandTilde(token, major, minor, patch, prerelease);
  if (op === ">" || op === ">=" || op === "<" || op === "<=") {
    if (minor === undefined || patch === undefined || isWild(minor) || isWild(patch)) invalid(token);
    return [{
      op,
      version: withPrerelease(component(major, token), component(minor, token), component(patch, token), prerelease, token),
    }];
  }
  return expandPartial(token, major, minor, patch, prerelease);
}

function expandPartial(
  token: string,
  major: string,
  minor: string | undefined,
  patch: string | undefined,
  prerelease: string | undefined,
): Comparator[] {
  const M = component(major, token);
  if (minor === undefined || isWild(minor)) {
    if (prerelease) invalid(token);
    return bounds(version(M, 0, 0), version(increment(M, token), 0, 0, [0]));
  }
  const m = component(minor, token);
  if (patch === undefined || isWild(patch)) {
    if (prerelease) invalid(token);
    return bounds(version(M, m, 0), version(M, increment(m, token), 0, [0]));
  }
  return [{
    op: "=",
    version: withPrerelease(M, m, component(patch, token), prerelease, token),
  }];
}

function expandCaret(
  token: string,
  major: string,
  minor: string | undefined,
  patch: string | undefined,
  prerelease: string | undefined,
): Comparator[] {
  const M = component(major, token);
  if (minor === undefined || isWild(minor)) {
    if (prerelease) invalid(token);
    return bounds(version(M, 0, 0), version(increment(M, token), 0, 0, [0]));
  }
  const m = component(minor, token);
  if (patch === undefined || isWild(patch)) {
    if (prerelease) invalid(token);
    if (M === 0) return bounds(version(0, m, 0), version(0, increment(m, token), 0, [0]));
    return bounds(version(M, m, 0), version(increment(M, token), 0, 0, [0]));
  }
  const p = component(patch, token);
  const lower = withPrerelease(M, m, p, prerelease, token);
  const upper = M === 0
    ? (m === 0 ? version(0, 0, increment(p, token), [0]) : version(0, increment(m, token), 0, [0]))
    : version(increment(M, token), 0, 0, [0]);
  return bounds(lower, upper);
}

function expandTilde(
  token: string,
  major: string,
  minor: string | undefined,
  patch: string | undefined,
  prerelease: string | undefined,
): Comparator[] {
  const M = component(major, token);
  if (minor === undefined || isWild(minor)) {
    if (prerelease) invalid(token);
    return bounds(version(M, 0, 0), version(increment(M, token), 0, 0, [0]));
  }
  const m = component(minor, token);
  if (patch === undefined || isWild(patch)) {
    if (prerelease) invalid(token);
    return bounds(version(M, m, 0), version(M, increment(m, token), 0, [0]));
  }
  return bounds(
    withPrerelease(M, m, component(patch, token), prerelease, token),
    version(M, increment(m, token), 0, [0]),
  );
}

interface Endpoint {
  major: string;
  minor?: string;
  patch?: string;
  prerelease?: string;
}

function parseEndpoint(token: string, range: string): Endpoint {
  let body = token;
  if (body.startsWith("v") && /[0-9]/.test(body.charAt(1))) body = body.slice(1);
  const match = VER.exec(body);
  if (!match) invalid(range);
  const endpoint = { major: match[1], minor: match[2], patch: match[3], prerelease: match[4] };
  const partial = isWild(endpoint.major) ||
    endpoint.minor === undefined ||
    isWild(endpoint.minor) ||
    endpoint.patch === undefined ||
    isWild(endpoint.patch);
  if (endpoint.prerelease && partial) invalid(range);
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
  if (isWild(endpoint.major)) return null;
  const major = component(endpoint.major, range);
  if (endpoint.minor === undefined || isWild(endpoint.minor)) return version(major, 0, 0);
  const minor = component(endpoint.minor, range);
  if (endpoint.patch === undefined || isWild(endpoint.patch)) return version(major, minor, 0);
  return withPrerelease(major, minor, component(endpoint.patch, range), endpoint.prerelease, range);
}

function hyphenUpper(endpoint: Endpoint, range: string): Comparator | null {
  if (isWild(endpoint.major)) return null;
  const major = component(endpoint.major, range);
  if (endpoint.minor === undefined || isWild(endpoint.minor)) {
    return { op: "<", version: version(increment(major, range), 0, 0, [0]) };
  }
  const minor = component(endpoint.minor, range);
  if (endpoint.patch === undefined || isWild(endpoint.patch)) {
    return { op: "<", version: version(major, increment(minor, range), 0, [0]) };
  }
  return {
    op: "<=",
    version: withPrerelease(major, minor, component(endpoint.patch, range), endpoint.prerelease, range),
  };
}

function compileSet(body: string, range: string): Comparator[] {
  const raw = body.split(/\s+/);
  const comparators: Comparator[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (/^(>=|<=|>|<|=|\^|~)$/.test(raw[i])) {
      const following = raw[i + 1];
      if (!following) invalid(range);
      comparators.push(...expand(raw[i] + following));
      i++;
      continue;
    }
    if (raw[i + 1] === "-" && raw[i + 2]) {
      comparators.push(...expandHyphen(raw[i], raw[i + 2], range));
      i += 2;
      continue;
    }
    if (raw[i] === "-") invalid(range);
    comparators.push(...expand(raw[i]));
  }
  return comparators;
}

function compile(range: string): Comparator[][] {
  if (range.trim() === "") invalid("empty");
  return range.split("||").map((set) => {
    const body = set.trim();
    if (!body) invalid(range);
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
  // Prereleases match only when the range names that same tuple, so
  // ^1.2.3-beta allows 1.2.3-beta.1 and not 1.2.4-beta.
  return set.some((comparator) =>
    comparator.op !== "any" &&
    comparator.version.prerelease.length > 0 &&
    comparator.version.major === current.major &&
    comparator.version.minor === current.minor &&
    comparator.version.patch === current.patch
  );
}

/** Whether `input` satisfies a range such as `^1.2`, `~1.2.3`, `>=1.2.3 <2.0.0`, or `1.x || 2.0.0`. */
export function satisfies(input: string | SemVer, range: string): boolean {
  if (typeof range !== "string") throw new Error("invalid range: empty");
  const current = typeof input === "string" ? parse(input) : input;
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

function versionOf(major: number, minor: number, patch: number, prerelease: readonly (string | number)[]): SemVer {
  return { major, minor, patch, prerelease, build: [] };
}

/** Concrete prerelease versions this clause actually accepts. */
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
    add(versionOf(major, minor, patch, [...prerelease, 0]));
    if (comparator.op === "<" || comparator.op === "<=") add(versionOf(major, minor, patch, [0]));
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
  // `<2.0.0` and `<2.0.0-0` admit the same versions: the numeric gap is only
  // prereleases, and those are excluded unless this clause names that tuple.
  if (!sameTuple(spec.version, allowed.version)) return false;
  if (spec.version.prerelease.length === 0 && spec.inclusive) return false;
  return !admittedProbes(specSet).some((probe) => sameTuple(probe, spec.version));
}

function anyCoveredBy(allowedSet: readonly Comparator[]): boolean {
  if (isAny(allowedSet)) return true;
  if (exactVersion(allowedSet)) return false;
  if (boundPair(allowedSet).upper) return false;
  return matchesSet(allowedSet, versionOf(0, 0, 0, []));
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
 * Whether every version accepted by `spec` also satisfies `allowed`.
 * `covers("^1.2", "^1.4.0")` is true; `covers("~1.2.3", "^1.2.3")` is false
 * because the caret can select 1.4.0.
 */
export function covers(allowed: string, spec: string): boolean {
  const policy = compile(allowed);
  const declared = compile(spec);
  return declared.every((specClause) => policy.some((allowedClause) => clauseSubset(specClause, allowedClause)));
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
  if (upper.patch > 0) return version(upper.major, upper.minor, upper.patch - 1);
  if (upper.minor > 0) return version(upper.major, upper.minor - 1, 0);
  if (upper.major > 0) return version(upper.major - 1, 0, 0);
  return version(0, 0, 0);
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

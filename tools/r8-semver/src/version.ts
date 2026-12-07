export interface SemVer {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly (string | number)[];
  readonly build: readonly string[];
}

const VERSION =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

function integer(value: string): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

function prerelease(value: string): (string | number)[] | null {
  const parts: (string | number)[] = [];
  for (const part of value.split(".")) {
    if (/^(?:0|[1-9]\d*)$/.test(part)) {
      const n = integer(part);
      if (n === null) return null;
      parts.push(n);
    } else {
      parts.push(part);
    }
  }
  return parts;
}

/** Parse a SemVer 2.0.0 version. A leading `v` is accepted. Returns null when invalid. */
export function parse(input: string): SemVer | null {
  if (typeof input !== "string") return null;
  const match = VERSION.exec(input.trim());
  if (!match) return null;
  const major = integer(match[1]);
  const minor = integer(match[2]);
  const patch = integer(match[3]);
  if (major === null || minor === null || patch === null) return null;
  const pre = match[4] === undefined ? [] : prerelease(match[4]);
  if (pre === null) return null;
  return {
    major,
    minor,
    patch,
    prerelease: pre,
    build: match[5] === undefined ? [] : match[5].split("."),
  };
}

export function valid(input: string): boolean {
  return parse(input) !== null;
}

export function assertVersion(input: string): SemVer {
  const parsed = parse(input);
  if (!parsed) throw new Error(`invalid semver: ${input}`);
  return parsed;
}

export function format(version: SemVer): string {
  const core = `${version.major}.${version.minor}.${version.patch}`;
  const pre = version.prerelease.length ? `-${version.prerelease.join(".")}` : "";
  const build = version.build.length ? `+${version.build.join(".")}` : "";
  return core + pre + build;
}

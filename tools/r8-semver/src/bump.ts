import { assertVersion, format, type SemVer } from "./version.ts";

export type Release = "major" | "minor" | "patch" | "prerelease";

const IDENTIFIER = /^(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)$/;

function asIdentifier(value: string): string | number {
  return /^(?:0|[1-9]\d*)$/.test(value) ? Number(value) : value;
}

function advancePrerelease(
  parts: readonly (string | number)[],
  name?: string,
): (string | number)[] {
  if (name !== undefined && parts[0] !== asIdentifier(name)) {
    return [asIdentifier(name), 0];
  }
  const next = parts.slice();
  for (let i = next.length - 1; i >= 0; i--) {
    if (typeof next[i] === "number") {
      next[i] = (next[i] as number) + 1;
      return next;
    }
  }
  next.push(0);
  return next;
}

/**
 * Bump a version. A prerelease of the same component is promoted to the
 * release (`1.2.3-rc.1` patch → `1.2.3`) instead of incrementing past it.
 * Build metadata is always dropped.
 */
export function bump(input: string | SemVer, release: Release, name?: string): string {
  if (release !== "major" && release !== "minor" && release !== "patch" && release !== "prerelease") {
    throw new Error(`invalid release: ${String(release)}`);
  }
  if (name !== undefined && release !== "prerelease") {
    throw new Error("prerelease identifier is only valid when bumping prerelease");
  }
  if (name !== undefined && !IDENTIFIER.test(name)) {
    throw new Error(`invalid prerelease identifier: ${name}`);
  }

  const current = typeof input === "string" ? assertVersion(input) : input;
  let major = current.major;
  let minor = current.minor;
  let patch = current.patch;
  let prerelease = current.prerelease;

  switch (release) {
    case "major":
      if (minor !== 0 || patch !== 0 || prerelease.length === 0) major += 1;
      minor = 0;
      patch = 0;
      prerelease = [];
      break;
    case "minor":
      if (patch !== 0 || prerelease.length === 0) minor += 1;
      patch = 0;
      prerelease = [];
      break;
    case "patch":
      if (prerelease.length === 0) patch += 1;
      prerelease = [];
      break;
    case "prerelease":
      if (prerelease.length === 0) {
        patch += 1;
        prerelease = name === undefined ? [0] : [asIdentifier(name), 0];
      } else {
        prerelease = advancePrerelease(prerelease, name);
      }
      break;
  }

  return format({ major, minor, patch, prerelease, build: [] });
}

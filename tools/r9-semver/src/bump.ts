import { assertVersion, format, type SemVer } from "./version.ts";

export type Release = "major" | "minor" | "patch" | "prerelease";

const IDENTIFIER = /^(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)$/;

function asIdentifier(value: string): string | number {
  if (!/^(?:0|[1-9]\d*)$/.test(value)) return value;
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`invalid prerelease identifier: ${value}`);
  return n;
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
    const part = next[i];
    if (typeof part !== "number") continue;
    const bumped = part + 1;
    if (!Number.isSafeInteger(bumped)) throw new Error("version component overflow");
    next[i] = bumped;
    return next;
  }
  next.push(0);
  return next;
}

function increment(value: number): number {
  const bumped = value + 1;
  if (!Number.isSafeInteger(bumped)) throw new Error("version component overflow");
  return bumped;
}

/**
 * Return the next version.
 * A prerelease is promoted when the bump releases that same component
 * (`1.2.3-rc.1` patch becomes `1.2.3`). Build metadata is dropped.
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
      if (minor !== 0 || patch !== 0 || prerelease.length === 0) major = increment(major);
      minor = 0;
      patch = 0;
      prerelease = [];
      break;
    case "minor":
      if (patch !== 0 || prerelease.length === 0) minor = increment(minor);
      patch = 0;
      prerelease = [];
      break;
    case "patch":
      if (prerelease.length === 0) patch = increment(patch);
      prerelease = [];
      break;
    case "prerelease":
      if (prerelease.length === 0) {
        patch = increment(patch);
        prerelease = name === undefined ? [0] : [asIdentifier(name), 0];
      } else {
        prerelease = advancePrerelease(prerelease, name);
      }
      break;
  }

  return format({ major, minor, patch, prerelease, build: [] });
}

import { format, parse } from "./version.ts";

export interface CoerceSuccess {
  ok: true;
  input: string;
  version: string;
}

export interface CoerceFailure {
  ok: false;
  input: string;
  reason: string;
}

export type CoerceResult = CoerceSuccess | CoerceFailure;

const OPERATOR = /^(?:>=|<=|==|\^|~|>|<|=)\s*/;
const HEAD = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?([\s\S]*)$/;
const IDENTIFIER = /^(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)$/;

function componentProblem(value: string, name: string): string | null {
  if (!/^(?:0|[1-9]\d*)$/.test(value)) return `leading zero in ${name}`;
  if (!Number.isSafeInteger(Number(value))) return "version component out of range";
  return null;
}

function prereleaseProblem(value: string): string | null {
  if (value === "") return "invalid prerelease";
  for (const part of value.split(".")) {
    if (!IDENTIFIER.test(part)) return "invalid prerelease";
    if (/^(?:0|[1-9]\d*)$/.test(part) && !Number.isSafeInteger(Number(part))) {
      return "version component out of range";
    }
  }
  return null;
}

function buildProblem(value: string): string | null {
  if (value === "") return "invalid build metadata";
  const parts = value.split(".");
  if (parts.some((part) => !/^[0-9A-Za-z-]+$/.test(part))) return "invalid build metadata";
  return null;
}

function tailProblem(tail: string): { pre?: string; build?: string } | { reason: string } {
  if (tail === "" || /^(?:\.\d+)+$/.test(tail)) return {};
  let rest = tail;
  let pre: string | undefined;
  let build: string | undefined;
  if (rest.startsWith("-")) {
    const plus = rest.indexOf("+");
    const prePart = plus === -1 ? rest.slice(1) : rest.slice(1, plus);
    const problem = prereleaseProblem(prePart);
    if (problem) return { reason: problem };
    pre = prePart;
    rest = plus === -1 ? "" : rest.slice(plus);
  }
  if (rest.startsWith("+")) {
    const problem = buildProblem(rest.slice(1));
    if (problem) return { reason: problem };
    build = rest.slice(1);
    rest = "";
  }
  if (rest !== "") return { reason: "invalid version" };
  return { pre, build };
}

/** Turn a loose version string into canonical semver, or explain why it cannot. */
export function coerceVersion(input: string): CoerceResult {
  const original = input;
  const trimmed = input.trim();
  if (trimmed === "") return { ok: false, input: original, reason: "empty version" };

  let body = trimmed.replace(OPERATOR, "");
  if (/^[vV]/.test(body)) body = body.slice(1);
  if (body === "" || !/^\d/.test(body)) {
    return {
      ok: false,
      input: original,
      reason: /\d/.test(trimmed) ? "invalid version" : "no version number",
    };
  }

  const match = HEAD.exec(body);
  if (!match) return { ok: false, input: original, reason: "invalid version" };
  const names = ["major", "minor", "patch"] as const;
  const numbers = [match[1], match[2] ?? "0", match[3] ?? "0"];
  for (let i = 0; i < numbers.length; i++) {
    const problem = componentProblem(numbers[i], names[i]);
    if (problem) return { ok: false, input: original, reason: problem };
  }

  const tail = tailProblem(match[4]);
  if ("reason" in tail) return { ok: false, input: original, reason: tail.reason };

  const candidate = `${numbers[0]}.${numbers[1]}.${numbers[2]}` +
    (tail.pre ? `-${tail.pre}` : "") +
    (tail.build ? `+${tail.build}` : "");
  const parsed = parse(candidate);
  if (!parsed) return { ok: false, input: original, reason: "invalid version" };
  return { ok: true, input: original, version: format(parsed) };
}

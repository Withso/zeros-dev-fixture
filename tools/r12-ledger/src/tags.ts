import { optionValue } from "./args.ts";
import { UsageError } from "./errors.ts";
import type { Entry } from "./types.ts";
import { CONTROL } from "./validate/text.ts";

export const MAX_TAGS = 20;
export const MAX_TAG = 40;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function tagIssue(value: unknown): string | null {
  if (typeof value !== "string") return "must be a string";
  if (value.length === 0 || value !== value.trim()) return "must be non-empty and have no surrounding whitespace";
  if (value.includes(",")) return "cannot contain a comma";
  if (CONTROL.test(value)) return "cannot contain control characters";
  if (value.length > MAX_TAG) return `must be at most ${MAX_TAG} characters`;
  if (!HAS_LETTER_OR_DIGIT.test(value)) return "must contain a letter or digit";
  return null;
}

export function parseTag(raw: string): string {
  const issue = tagIssue(raw);
  if (issue) throw new UsageError(`Invalid tag "${raw}". A tag ${issue}.`);
  return raw;
}

export function takeTags(args: string[]): { rest: string[]; tags: string[] } {
  const rest: string[] = [];
  const tags: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--tag" || arg.startsWith("--tag=")) {
      const parsed = optionValue(args, i, "--tag", "--tag requires a tag.");
      i = parsed.next;
      for (const part of parsed.value.split(",")) {
        const tag = parseTag(part.trim());
        if (seen.has(tag)) throw new UsageError(`Tag "${tag}" is repeated.`);
        seen.add(tag);
        tags.push(tag);
      }
    } else {
      rest.push(arg);
    }
  }
  if (tags.length > MAX_TAGS) throw new UsageError(`An entry can have at most ${MAX_TAGS} tags.`);
  return { rest, tags };
}

export function hasTags(entry: Entry, tags: string[]): boolean {
  if (tags.length === 0) return true;
  const owned = new Set(entry.tags ?? []);
  return tags.every((tag) => owned.has(tag));
}

export function tagPhrase(tags: string[]): string {
  return tags.length === 0 ? "" : ` tagged ${tags.join(" and ")}`;
}

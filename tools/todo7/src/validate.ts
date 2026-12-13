import { parseCommandArgs, type FlagDef } from "./args.ts";
import { isValidDate } from "./dates.ts";
import { UsageError } from "./errors.ts";
import { MAX_TAG_COUNT, MAX_TAG_LENGTH, MAX_TEXT_LENGTH } from "./limits.ts";
import { isPriority, type Priority, isValidTag } from "./store.ts";

const CONTROL = /[\u0000-\u001F\u007F]/;
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

export interface AddInput {
  text: string;
  tags: string[];
  due: string | null;
  priority: Priority;
}

export interface ListQuery {
  status: "--all" | "--pending" | "--done";
  tags: string[];
  dueBefore?: string;
  dueOn?: string;
  dueAfter?: string;
  overdue: boolean;
  priority?: Priority;
  sort?: "priority";
}

const ADD_FLAGS: Record<string, FlagDef> = {
  "--tag": { kind: "string", repeat: true },
  "--due": { kind: "string" },
  "--priority": { kind: "string" },
};

const LIST_FLAGS: Record<string, FlagDef> = {
  "--all": { kind: "boolean" },
  "--pending": { kind: "boolean" },
  "--done": { kind: "boolean" },
  "--overdue": { kind: "boolean" },
  "--tag": { kind: "string", repeat: true },
  "--due-before": { kind: "string" },
  "--due-on": { kind: "string" },
  "--due-after": { kind: "string" },
  "--priority": { kind: "string" },
  "--sort": { kind: "string" },
};

export function parseAddArgs(args: string[]): AddInput {
  const { positionals, values } = parseCommandArgs(args, ADD_FLAGS);
  const dueRaw = values["--due"]?.[0];
  return {
    text: parseTaskText(positionals),
    tags: parseTags(values["--tag"] ?? [], { max: MAX_TAG_COUNT }),
    due: dueRaw === undefined ? null : parseDueDate("--due", dueRaw),
    priority: values["--priority"] ? parsePriority("--priority", values["--priority"][0]) : "normal",
  };
}

export interface SearchQuery {
  text: string;
  tags: string[];
  dueBefore?: string;
}

const SEARCH_FLAGS: Record<string, FlagDef> = {
  "--tag": { kind: "string", repeat: true },
  "--due-before": { kind: "string" },
};

export function parseSearchArgs(args: string[]): SearchQuery {
  const { positionals, values } = parseCommandArgs(args, SEARCH_FLAGS);
  const text = positionals.join(" ").trim();
  if (!text) {
    throw new UsageError("search requires some text; search text cannot be blank or whitespace-only.");
  }
  if (CONTROL.test(text)) throw new UsageError("search text cannot contain control characters.");
  return {
    text,
    tags: parseTags(values["--tag"] ?? []),
    dueBefore: optionalDate("--due-before", values),
  };
}

export function parseListArgs(args: string[]): ListQuery {
  const { positionals, values } = parseCommandArgs(args, LIST_FLAGS);
  if (positionals.length) throw new UsageError("list does not take positional arguments.");
  return {
    status: parseListStatus(values),
    tags: parseTags(values["--tag"] ?? []),
    dueBefore: optionalDate("--due-before", values),
    dueOn: optionalDate("--due-on", values),
    dueAfter: optionalDate("--due-after", values),
    overdue: Boolean(values["--overdue"]),
    priority: values["--priority"] ? parsePriority("--priority", values["--priority"][0]) : undefined,
    sort: parseSort(values["--sort"]?.[0]),
  };
}

export interface EditInput {
  id: number;
  text?: string;
  tags?: string[];
  due?: string | null;
  priority?: Priority;
}

const EDIT_FLAGS: Record<string, FlagDef> = {
  "--tag": { kind: "string", repeat: true },
  "--due": { kind: "string" },
  "--clear-tags": { kind: "boolean" },
  "--clear-due": { kind: "boolean" },
  "--priority": { kind: "string" },
};

export function parseEditArgs(args: string[]): EditInput {
  const { positionals, values } = parseCommandArgs(args, EDIT_FLAGS);
  if (positionals.length === 0) throw new UsageError("edit requires a positive integer id.");
  const id = parseId(positionals[0], "edit");
  const text = positionals.length > 1 ? parseTaskText(positionals.slice(1), "edit") : undefined;
  if (values["--tag"] && values["--clear-tags"]) {
    throw new UsageError("edit cannot use --tag and --clear-tags together.");
  }
  if (values["--due"] && values["--clear-due"]) {
    throw new UsageError("edit cannot use --due and --clear-due together.");
  }
  let tags: string[] | undefined;
  if (values["--clear-tags"]) tags = [];
  else if (values["--tag"]) tags = parseTags(values["--tag"], { max: MAX_TAG_COUNT });
  let due: string | null | undefined;
  if (values["--clear-due"]) due = null;
  else if (values["--due"]) due = parseDueDate("--due", values["--due"][0]);
  const priority = values["--priority"] ? parsePriority("--priority", values["--priority"][0]) : undefined;
  if (text === undefined && tags === undefined && due === undefined && priority === undefined) {
    throw new UsageError("edit requires a new text, --tag, --clear-tags, --due, or --clear-due.");
  }
  return { id, text, tags, due, priority };
}

export function parseIdArgs(cmd: "done" | "remove" | "edit", args: string[]): number {
  const { positionals } = parseCommandArgs(args, {});
  if (positionals.length !== 1) {
    if (positionals.length === 0) throw new UsageError(`${cmd} requires a positive integer id.`);
    throw new UsageError(`${cmd} takes one id, but got ${positionals.length} arguments.`);
  }
  return parseId(positionals[0], cmd);
}

export function parseTaskText(positionals: string[], label = "add"): string {
  const text = positionals.join(" ").trim();
  if (!text) {
    throw new UsageError(`${label} requires some text; task text cannot be blank or whitespace-only.`);
  }
  if (CONTROL.test(text)) throw new UsageError("task text cannot contain control characters.");
  if (text.length > MAX_TEXT_LENGTH) {
    throw new UsageError(`task text is ${text.length} characters; the maximum is ${MAX_TEXT_LENGTH}.`);
  }
  return text;
}

export function parseTags(raw: string[], options: { max?: number } = {}): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    for (const piece of item.split(",")) {
      if (CONTROL.test(piece)) throw new UsageError("invalid tag: tags cannot contain control characters.");
      const tag = piece.trim();
      if (!tag) throw new UsageError(`invalid tag in "${item}": tags must not be empty.`);
      if (tag.length > MAX_TAG_LENGTH) {
        throw new UsageError(`invalid tag "${tag}": tags must be at most ${MAX_TAG_LENGTH} characters.`);
      }
      if (!isValidTag(tag)) {
        throw new UsageError(
          `invalid tag "${tag}": tags must start with an ASCII letter or digit and may contain only ASCII letters, digits, underscores, and hyphens.`,
        );
      }
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
    }
  }
  if (options.max !== undefined && tags.length > options.max) {
    throw new UsageError(`too many tags: a todo can have at most ${options.max}.`);
  }
  return tags;
}

export function parsePriority(flag: string, value: string): Priority {
  const normalized = value.toLowerCase();
  if (value !== value.trim() || !isPriority(normalized)) {
    throw new UsageError(`${flag} must be low, normal, or high; got "${value}".`);
  }
  return normalized;
}

function parseSort(value: string | undefined): "priority" | undefined {
  if (value === undefined) return undefined;
  if (value !== "priority") throw new UsageError(`--sort must be priority; got "${value}".`);
  return "priority";
}

export function parseDueDate(flag: string, value: string): string {
  if (value !== value.trim() || !DATE_SHAPE.test(value)) {
    throw new UsageError(`${flag} must be YYYY-MM-DD with no extra characters; got "${value}".`);
  }
  if (!isValidDate(value)) throw new UsageError(`${flag} is not a real calendar date: "${value}".`);
  return value;
}

export function parseId(arg: string, cmd: string): number {
  if (!/^[1-9]\d*$/.test(arg)) {
    if (/^0\d+$/.test(arg)) throw new UsageError(`${cmd} id must not have leading zeros; got "${arg}".`);
    throw new UsageError(`${cmd} id must be a positive integer; got "${arg}".`);
  }
  const id = Number(arg);
  if (!Number.isSafeInteger(id)) throw new UsageError(`${cmd} id is too large; got "${arg}".`);
  return id;
}

function parseListStatus(values: Record<string, string[]>): ListQuery["status"] {
  const pending = Boolean(values["--pending"]);
  const done = Boolean(values["--done"]);
  const all = Boolean(values["--all"]);
  if (Number(pending) + Number(done) + Number(all) > 1) {
    throw new UsageError("choose only one of --all, --pending, or --done.");
  }
  if (pending) return "--pending";
  if (done) return "--done";
  return "--all";
}

function optionalDate(flag: string, values: Record<string, string[]>): string | undefined {
  const raw = values[flag]?.[0];
  if (raw === undefined) return undefined;
  return parseDueDate(flag, raw);
}

export function parseImportPath(args: string[]): string {
  const { positionals } = parseCommandArgs(args, {});
  if (positionals.length !== 1) {
    if (positionals.length === 0) throw new UsageError("import requires a CSV file path.");
    throw new UsageError(`import takes one CSV file path, but got ${positionals.length} arguments.`);
  }
  if (positionals[0].trim() === "") throw new UsageError("import requires a CSV file path.");
  return positionals[0];
}

export function parseNoArgs(cmd: "export" | "stats" | "clear-done" | "undo", args: string[]): void {
  const { positionals } = parseCommandArgs(args, {});
  if (positionals.length) throw new UsageError(`${cmd} does not take positional arguments.`);
}

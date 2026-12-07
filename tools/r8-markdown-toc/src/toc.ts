export const DEFAULT_START = "<!-- r8-markdown-toc:start -->";
export const DEFAULT_END = "<!-- r8-markdown-toc:end -->";

export const BULLETS = ["-", "*", "+", "1."] as const;

export type Bullet = (typeof BULLETS)[number];

export function isBullet(value: string): value is Bullet {
  return (BULLETS as readonly string[]).includes(value);
}

export interface TocOptions {
  minLevel: number;
  maxLevel: number;
  /** Shallowest nested list level to emit. 1 is the top of the list. */
  minDepth: number;
  /** How many nested list levels to emit, counting from the shallowest included heading. */
  maxDepth: number;
  /** Regular expressions matched against heading text. Any match is omitted. */
  exclude: readonly string[];
  bullet: Bullet;
  skipTitle: boolean;
  startMarker: string;
  endMarker: string;
}

export const DEFAULT_OPTIONS: TocOptions = {
  minLevel: 1,
  maxLevel: 6,
  minDepth: 1,
  maxDepth: 6,
  exclude: [],
  bullet: "-",
  skipTitle: false,
  startMarker: DEFAULT_START,
  endMarker: DEFAULT_END,
};

export interface Heading {
  /** 1-based line of the heading text in the input. Setext uses the text line. */
  line: number;
  level: number;
  /** Visible label used in the table of contents. */
  text: string;
  /** Fragment without the leading "#". */
  slug: string;
}

export interface UpdateResult {
  markdown: string;
  changed: boolean;
  headings: Heading[];
}

export interface TocJsonRecord {
  source: string;
  changed: boolean;
  headings: Heading[];
  markdown: string;
}

export function formatTocJson(records: readonly TocJsonRecord[]): string {
  return `${JSON.stringify(records, null, 2)}\n`;
}

export interface LintIssue {
  /** 1-based line of the heading that failed. */
  line: number;
  rule: "empty-heading" | "skipped-heading-level";
  message: string;
}

export function lintMarkdown(source: string, partial: Partial<TocOptions> = {}): LintIssue[] {
  const options = resolveOptions(partial);
  assertOptions(options);
  const document = splitDocument(source);
  const scanned = scan(document.lines, options);
  return lintHeadings(scanned.items);
}

function lintHeadings(headings: readonly RawHeading[]): LintIssue[] {
  const issues: LintIssue[] = [];
  let previousLevel: number | undefined;
  for (const heading of headings) {
    if (heading.text.length === 0) {
      issues.push({ line: heading.line, rule: "empty-heading", message: "empty heading" });
    }
    if (previousLevel !== undefined && heading.level > previousLevel + 1) {
      const skipped: string[] = [];
      for (let level = previousLevel + 1; level < heading.level; level += 1) {
        skipped.push(`h${level}`);
      }
      issues.push({
        line: heading.line,
        rule: "skipped-heading-level",
        message: `skipped heading level: h${previousLevel} to h${heading.level} skips ${skipped.join(", ")}`,
      });
    }
    previousLevel = heading.level;
  }
  return issues;
}

export class TocError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TocError";
  }
}

interface DocumentParts {
  bom: string;
  newline: "\n" | "\r\n";
  lines: string[];
  trailingNewline: boolean;
}

interface RawHeading {
  line: number;
  level: number;
  text: string;
}

interface Region {
  start: number;
  end: number;
}

interface Scan {
  items: RawHeading[];
  region: Region | null;
  insertAt: number;
}

const CODE_SLOT = "\uE000";

export function headingPlainText(raw: string): string {
  const codes: string[] = [];
  let text = raw.replace(/(`+)([^\n]*?)\1/g, (_match, _quotes: string, code: string) => {
    const token = `${CODE_SLOT}${codes.length}${CODE_SLOT}`;
    codes.push(code);
    return token;
  });
  text = text.replace(/(?<!\\)!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1");
  text = text.replace(/(?<!\\)!\[([^\]]*)\]\[[^\]]*\]/g, "$1");
  text = text.replace(/(?<!\\)\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1");
  text = text.replace(/(?<!\\)\[([^\]]*)\]\[[^\]]*\]/g, "$1");
  text = text.replace(/<([a-z][a-z0-9+.-]*:[^>\s]+)>/gi, "$1");
  text = text.replace(/<([^\s<>@]+@[^\s<>@]+)>/g, "$1");
  text = stripComments(text);
  text = text.replace(/<\/?[A-Za-z][^>\n]*>/g, "");
  text = stripEmphasis(text);
  text = decodeEntities(text);
  text = text.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, "$1");
  text = text.replace(new RegExp(`${CODE_SLOT}(\\d+)${CODE_SLOT}`, "g"), (_match, index: string) => {
    return codes[Number(index)] ?? "";
  });
  return text.replace(/\s+/g, " ").trim().normalize("NFC");
}

export function slugify(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");
}

function resolveOptions(partial: Partial<TocOptions>): TocOptions {
  return {
    minLevel: partial.minLevel ?? DEFAULT_OPTIONS.minLevel,
    maxLevel: partial.maxLevel ?? DEFAULT_OPTIONS.maxLevel,
    minDepth: partial.minDepth ?? DEFAULT_OPTIONS.minDepth,
    maxDepth: partial.maxDepth ?? DEFAULT_OPTIONS.maxDepth,
    exclude: partial.exclude ?? DEFAULT_OPTIONS.exclude,
    bullet: partial.bullet ?? DEFAULT_OPTIONS.bullet,
    skipTitle: partial.skipTitle ?? DEFAULT_OPTIONS.skipTitle,
    startMarker: partial.startMarker ?? DEFAULT_OPTIONS.startMarker,
    endMarker: partial.endMarker ?? DEFAULT_OPTIONS.endMarker,
  };
}

function assertOptions(options: TocOptions): void {
  if (!isBullet(options.bullet)) {
    throw new TocError(`bullet must be one of ${BULLETS.join(", ")}`);
  }
  if (!Number.isInteger(options.minLevel) || options.minLevel < 1 || options.minLevel > 6) {
    throw new TocError("minimum heading level must be an integer from 1 to 6");
  }
  if (!Number.isInteger(options.maxLevel) || options.maxLevel < 1 || options.maxLevel > 6) {
    throw new TocError("maximum heading level must be an integer from 1 to 6");
  }
  if (!Number.isInteger(options.minDepth) || options.minDepth < 1 || options.minDepth > 6) {
    throw new TocError("minimum list depth must be an integer from 1 to 6");
  }
  if (!Number.isInteger(options.maxDepth) || options.maxDepth < 1 || options.maxDepth > 6) {
    throw new TocError("maximum list depth must be an integer from 1 to 6");
  }
  if (options.minDepth > options.maxDepth) {
    throw new TocError("minimum list depth cannot be greater than maximum list depth");
  }
  compileExclude(options.exclude);
  if (options.minLevel > options.maxLevel) {
    throw new TocError("minimum heading level cannot be greater than maximum heading level");
  }
  if (options.startMarker.trim() === "" || options.endMarker.trim() === "") {
    throw new TocError("table of contents markers must not be empty");
  }
  if (options.startMarker.includes("\n") || options.endMarker.includes("\n")) {
    throw new TocError("table of contents markers must be a single line");
  }
  if (options.startMarker === options.endMarker) {
    throw new TocError("table of contents markers must be different");
  }
}

export function updateMarkdown(source: string, partial: Partial<TocOptions> = {}): UpdateResult {
  const options = resolveOptions(partial);
  assertOptions(options);
  const document = splitDocument(source);
  const scanned = scan(document.lines, options);
  const headings = selectHeadings(assignSlugs(scanned.items), options);
  const indent = scanned.region === null ? "" : leadingWhitespace(document.lines[scanned.region.start] ?? "");
  const block = withIndent(indent, renderBlock(headings, options));
  const lines =
    scanned.region === null
      ? insertBlock(document.lines, scanned.insertAt, block)
      : replaceRegion(document.lines, scanned.region, block);
  const markdown = joinDocument(document, lines);
  return {
    markdown,
    changed: markdown !== source,
    headings,
  };
}

function assignSlugs(items: readonly RawHeading[]): Heading[] {
  const occurrences = new Map<string, number>();
  return items.map((item) => {
    const base = slugify(item.text);
    let slug = base;
    while (occurrences.has(slug)) {
      const count = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, count);
      slug = `${base}-${count}`;
    }
    occurrences.set(slug, 0);
    return { line: item.line, level: item.level, text: item.text, slug };
  });
}

export function compileExclude(patterns: readonly string[]): RegExp[] {
  return patterns.map((pattern) => {
    if (pattern.length === 0) {
      throw new TocError("exclude pattern must not be empty");
    }
    try {
      return new RegExp(pattern, "u");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new TocError(`exclude pattern is not a valid regular expression: ${pattern} (${detail})`);
    }
  });
}

function selectHeadings(headings: readonly Heading[], options: TocOptions): Heading[] {
  const excluded = compileExclude(options.exclude);
  const titleIndex = options.skipTitle && headings[0]?.level === 1 ? 0 : -1;
  const leveled = headings.filter((heading, index) => {
    if (index === titleIndex) {
      return false;
    }
    if (heading.level < options.minLevel || heading.level > options.maxLevel) {
      return false;
    }
    return !excluded.some((pattern) => pattern.test(heading.text));
  });
  let minLevel = 6;
  for (const heading of leveled) {
    if (heading.level < minLevel) {
      minLevel = heading.level;
    }
  }
  return leveled.filter((heading) => {
    const depth = heading.level - minLevel + 1;
    return depth >= options.minDepth && depth <= options.maxDepth;
  });
}

function renderBlock(headings: readonly Heading[], options: TocOptions): string[] {
  return [options.startMarker, ...renderEntries(headings, options.bullet), options.endMarker];
}

function renderEntries(headings: readonly Heading[], bullet: Bullet): string[] {
  if (headings.length === 0) {
    return [];
  }
  let minLevel = 6;
  for (const heading of headings) {
    if (heading.level < minLevel) {
      minLevel = heading.level;
    }
  }
  const counters = new Map<number, number>();
  const markerWidths: number[] = [];
  const gapWidth = bullet === "1." ? 3 : 2;
  return headings.map((heading) => {
    const depth = heading.level - minLevel;
    for (const key of [...counters.keys()]) {
      if (key > depth) {
        counters.delete(key);
      }
    }
    const number = (counters.get(depth) ?? 0) + 1;
    counters.set(depth, number);
    const marker = bullet === "1." ? `${number}.` : bullet;
    markerWidths[depth] = marker.length + 1;
    let columns = 0;
    for (let index = 0; index < depth; index += 1) {
      columns += markerWidths[index] ?? gapWidth;
    }
    const label = heading.text.length === 0 ? "(empty)" : escapeLinkText(heading.text);
    return `${" ".repeat(columns)}${marker} [${label}](#${heading.slug})`;
  });
}

function escapeLinkText(text: string): string {
  return text.replace(/[\\[\]]/g, (character) => `\\${character}`);
}

function splitDocument(source: string): DocumentParts {
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = bom.length > 0 ? source.slice(1) : source;
  const newline: "\n" | "\r\n" = body.includes("\r\n") ? "\r\n" : "\n";
  if (body.length === 0) {
    return { bom, newline, lines: [], trailingNewline: false };
  }
  const trailingNewline = body.endsWith("\n");
  const lines = body.split(/\r?\n/);
  if (trailingNewline) {
    lines.pop();
  }
  return { bom, newline, lines, trailingNewline };
}

function joinDocument(document: DocumentParts, lines: readonly string[]): string {
  if (lines.length === 0) {
    return document.bom + (document.trailingNewline ? document.newline : "");
  }
  const trailing = document.lines.length === 0 ? true : document.trailingNewline;
  return document.bom + lines.join(document.newline) + (trailing ? document.newline : "");
}

function insertBlock(lines: readonly string[], index: number, block: readonly string[]): string[] {
  const before = lines.slice(0, index);
  const after = lines.slice(index);
  const result = [...before];
  if (result.length > 0 && result[result.length - 1] !== "") {
    result.push("");
  }
  result.push(...block);
  if (after.length > 0 && after[0] !== "") {
    result.push("");
  }
  result.push(...after);
  return result;
}

function replaceRegion(lines: readonly string[], region: Region, block: readonly string[]): string[] {
  return [...lines.slice(0, region.start), ...block, ...lines.slice(region.end + 1)];
}

function leadingWhitespace(line: string): string {
  return /^[ \t]*/.exec(line)?.[0] ?? "";
}

function withIndent(indent: string, lines: readonly string[]): string[] {
  if (indent.length === 0) {
    return [...lines];
  }
  return lines.map((line) => `${indent}${line}`);
}

function scan(lines: readonly string[], options: TocOptions): Scan {
  const frontEnd = frontMatterEnd(lines);
  const items: RawHeading[] = [];
  let region: Region | null = null;
  let regionStart: number | null = null;
  let insertAt: number | null = null;
  let inFence: { char: "`" | "~"; length: number } | null = null;
  let inComment = false;
  let candidate: { parts: string[]; line: number } | null = null;

  const add = (level: number, text: string, line: number, after: number): void => {
    items.push({ level, text, line });
    if (insertAt === null) {
      insertAt = after;
    }
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    if (regionStart !== null) {
      if (trimmed === options.endMarker) {
        region = { start: regionStart, end: index };
        regionStart = null;
        candidate = null;
      }
      continue;
    }

    if (index < frontEnd) {
      if (trimmed === options.startMarker) {
        if (region !== null) {
          throw new TocError("multiple table of contents regions");
        }
        regionStart = index;
        candidate = null;
      } else if (trimmed === options.endMarker) {
        throw new TocError("closing table of contents marker without an opening marker");
      }
      continue;
    }

    if (inFence !== null) {
      if (isFenceClose(line, inFence)) {
        inFence = null;
      }
      candidate = null;
      continue;
    }

    const opened = fenceOpen(line);
    if (opened !== null) {
      inFence = opened;
      candidate = null;
      continue;
    }

    if (inComment) {
      inComment = nextCommentState(line, true).inComment;
      candidate = null;
      continue;
    }

    if (trimmed === options.startMarker) {
      if (region !== null) {
        throw new TocError("multiple table of contents regions");
      }
      regionStart = index;
      inComment = nextCommentState(line, false).inComment;
      candidate = null;
      continue;
    }
    if (trimmed === options.endMarker) {
      throw new TocError("closing table of contents marker without an opening marker");
    }

    const comment = nextCommentState(line, false);
    // A comment that starts after other text hides only the rest of this line.
    // A comment that starts the line and stays open hides the following lines.
    if (trimmed.startsWith("<!--")) {
      inComment = comment.inComment;
    }
    if (comment.hidden || stripComments(line).trim() === "") {
      candidate = null;
      continue;
    }

    const atx = parseAtx(line);
    if (atx !== undefined) {
      add(atx.level, headingPlainText(atx.raw), index + 1, index + 1);
      candidate = null;
      continue;
    }

    const underline = setextUnderline(line);
    if (candidate !== null && underline !== undefined) {
      add(underline, headingPlainText(candidate.parts.join(" ")), candidate.line, index + 1);
      candidate = null;
      continue;
    }

    if (isSetextContent(line)) {
      const part = line.trim();
      if (candidate === null) {
        candidate = { parts: [part], line: index + 1 };
      } else {
        candidate.parts.push(part);
      }
      continue;
    }

    candidate = null;
  }

  if (regionStart !== null) {
    throw new TocError(`unclosed table of contents: missing closing marker ${options.endMarker}`);
  }

  return { items, region, insertAt: insertAt ?? frontEnd };
}

function frontMatterEnd(lines: readonly string[]): number {
  if (!isFrontDelimiter(lines[0] ?? "")) {
    return 0;
  }
  for (let index = 1; index < lines.length; index += 1) {
    if (isFrontDelimiter(lines[index] ?? "")) {
      return index + 1;
    }
  }
  return 0;
}

function isFrontDelimiter(line: string): boolean {
  return /^---[ \t]*$/.test(line);
}

interface CommentState {
  inComment: boolean;
  hidden: boolean;
}

function nextCommentState(line: string, inComment: boolean): CommentState {
  let comment = inComment;
  let visible = 0;
  let index = 0;
  while (index < line.length) {
    if (comment) {
      const end = line.indexOf("-->", index);
      if (end === -1) {
        return { inComment: true, hidden: visible === 0 };
      }
      comment = false;
      index = end + 3;
      continue;
    }
    const start = line.indexOf("<!--", index);
    if (start === -1) {
      visible += line.length - index;
      break;
    }
    visible += start - index;
    comment = true;
    index = start + 4;
  }
  return { inComment: comment, hidden: visible === 0 };
}

function stripComments(line: string): string {
  let result = "";
  let index = 0;
  while (index < line.length) {
    const start = line.indexOf("<!--", index);
    if (start === -1) {
      return result + line.slice(index);
    }
    result += line.slice(index, start);
    const end = line.indexOf("-->", start + 4);
    if (end === -1) {
      return result;
    }
    index = end + 3;
  }
  return result;
}

function fenceOpen(line: string): { char: "`" | "~"; length: number } | null {
  const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
  if (match === null) {
    return null;
  }
  const token = match[2] ?? "";
  const info = match[3] ?? "";
  const char = token[0];
  if ((char !== "`" && char !== "~") || (char === "`" && info.includes("`"))) {
    return null;
  }
  return { char, length: token.length };
}

function isFenceClose(line: string, fence: { char: "`" | "~"; length: number }): boolean {
  const match = /^( {0,3})(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (match === null) {
    return false;
  }
  const token = match[2] ?? "";
  return token[0] === fence.char && token.length >= fence.length;
}

function parseAtx(line: string): { level: number; raw: string } | undefined {
  const match = /^( {0,3})(#{1,6})(?:[ \t](.*))?$/.exec(line);
  if (match === null) {
    return undefined;
  }
  const marks = match[2];
  if (marks === undefined) {
    return undefined;
  }
  return { level: marks.length, raw: stripAtxClosing(match[3] ?? "").trim() };
}

function stripAtxClosing(content: string): string {
  let end = content.length;
  while (end > 0 && isHorizontalSpace(content[end - 1])) {
    end -= 1;
  }
  let hashStart = end;
  while (hashStart > 0 && content[hashStart - 1] === "#") {
    hashStart -= 1;
  }
  const before = hashStart === 0 ? undefined : content[hashStart - 1];
  if (hashStart < end && (hashStart === 0 || isHorizontalSpace(before))) {
    end = hashStart;
    while (end > 0 && isHorizontalSpace(content[end - 1])) {
      end -= 1;
    }
  }
  return content.slice(0, end);
}

function isHorizontalSpace(char: string | undefined): boolean {
  return char === " " || char === "\t";
}

function setextUnderline(line: string): 1 | 2 | undefined {
  const match = /^( {0,3})(=+|-+)[ \t]*$/.exec(line);
  if (match === null) {
    return undefined;
  }
  return (match[2] ?? "").startsWith("=") ? 1 : 2;
}

function isSetextContent(line: string): boolean {
  if (stripComments(line).trim() === "") {
    return false;
  }
  if (/^ {4,}/.test(line) || line.startsWith("\t")) {
    return false;
  }
  if (parseAtx(line) !== undefined || setextUnderline(line) !== undefined) {
    return false;
  }
  if (fenceOpen(line) !== null) {
    return false;
  }
  if (/^( {0,3})>/.test(line)) {
    return false;
  }
  if (/^( {0,3})[-*+]([ \t]|$)/.test(line)) {
    return false;
  }
  if (/^( {0,3})\d{1,9}[.)]([ \t]|$)/.test(line)) {
    return false;
  }
  if (/^( {0,3})((\*[ \t]*){3,}|(-\s*){3,}|(_[ \t]*){3,})$/.test(line)) {
    return false;
  }
  return true;
}

function stripEmphasis(text: string): string {
  let current = text;
  for (let pass = 0; pass < 4; pass += 1) {
    const next = current
      .replace(/(?<!\\)\*\*\*([^*]+)\*\*\*/g, "$1")
      .replace(/(?<!\\)___([^_]+)___/g, "$1")
      .replace(/(?<!\\)\*\*([^*]+)\*\*/g, "$1")
      .replace(/(?<!\\)__([^_]+)__/g, "$1")
      .replace(/(?<!\\)\*([^*]+)\*/g, "$1")
      .replace(/(^|[^\p{L}\p{N}\\])_([^_\n]+)_(?=$|[^\p{L}\p{N}])/gu, "$1$2")
      .replace(/(?<!\\)~~([^~]+)~~/g, "$1");
    if (next === current) {
      return current;
    }
    current = next;
  }
  return current;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec: string) => fromCodePoint(Number(dec)))
    .replaceAll("&nbsp;", " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function fromCodePoint(code: number): string {
  if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) {
    return "";
  }
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

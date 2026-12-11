export const DEFAULT_START = "<!-- r12-markdown-toc:start -->";
export const DEFAULT_END = "<!-- r12-markdown-toc:end -->";

export const TOC_STYLES = ["bullets", "numbers"] as const;

export type TocStyle = (typeof TOC_STYLES)[number];

export function isTocStyle(value: string): value is TocStyle {
  return (TOC_STYLES as readonly string[]).includes(value);
}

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
  /** Deepest nested list level to emit. 1 is only the shallowest included heading. */
  maxDepth: number;
  /** bullets uses "-"; numbers uses "1.", "2.", and so on. */
  tocStyle: TocStyle;
  /** List marker. "1." numbers the list; "-", "*", and "+" are unordered. */
  bullet: Bullet;
  /** Regular expressions matched against heading text. When any are set, a heading must match one. */
  include: readonly string[];
  /** Regular expressions matched against heading text. Any match is omitted. */
  exclude: readonly string[];
  /** When true, include and exclude patterns ignore case. */
  ignoreCase: boolean;
  /** Omit headings that sit inside an HTML details element. They still use an anchor. */
  skipDetails: boolean;
  /** When set, and the file has no table-of-contents region, insert after this exact line. */
  insertAfter?: string;
  /** Optional line inside the table of contents, after the opening marker. */
  contents?: string;
  skipTitle: boolean;
  startMarker: string;
  endMarker: string;
}

export const DEFAULT_OPTIONS: TocOptions = {
  minLevel: 1,
  maxLevel: 6,
  minDepth: 1,
  maxDepth: 6,
  tocStyle: "bullets",
  bullet: "-",
  include: [],
  exclude: [],
  ignoreCase: false,
  skipDetails: false,
  skipTitle: false,
  startMarker: DEFAULT_START,
  endMarker: DEFAULT_END,
};

export interface Heading {
  /** 1-based line of the heading text. Setext uses the first text line. */
  line: number;
  level: number;
  text: string;
  /** Fragment without the leading "#". */
  slug: string;
}

export interface UpdateResult {
  markdown: string;
  changed: boolean;
  headings: Heading[];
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
  /** True when an HTML details element was already open at the start of this line. */
  inDetails: boolean;
}

interface Region {
  start: number;
  end: number;
}

const CODE_SLOT = "\uE000";

export function headingPlainText(raw: string): string {
  const codes: string[] = [];
  let text = raw.replace(/(`+)([^\n]*?)\1/g, (_match, _quotes: string, code: string) => {
    codes.push(code);
    return `${CODE_SLOT}${codes.length - 1}${CODE_SLOT}`;
  });
  text = text.replace(/(?<!\\)!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1");
  text = text.replace(/(?<!\\)\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1");
  text = text.replace(/(?<!\\)\[([^\]]*)\]\[[^\]]*\]/g, "$1");
  text = stripComments(text);
  text = text.replace(/<\/?[A-Za-z][^>\n]*>/g, "");
  text = stripEmphasis(text);
  text = text
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec: string) => fromCodePoint(Number(dec)))
    .replaceAll("&nbsp;", " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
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
  const tocStyle = partial.tocStyle ?? DEFAULT_OPTIONS.tocStyle;
  const bullet = partial.bullet ?? (tocStyle === "numbers" ? "1." : "-");
  return {
    minLevel: partial.minLevel ?? DEFAULT_OPTIONS.minLevel,
    maxLevel: partial.maxLevel ?? DEFAULT_OPTIONS.maxLevel,
    minDepth: partial.minDepth ?? DEFAULT_OPTIONS.minDepth,
    maxDepth: partial.maxDepth ?? DEFAULT_OPTIONS.maxDepth,
    tocStyle: bullet === "1." ? "numbers" : tocStyle === "numbers" ? "bullets" : tocStyle,
    bullet,
    include: partial.include ?? DEFAULT_OPTIONS.include,
    exclude: partial.exclude ?? DEFAULT_OPTIONS.exclude,
    ignoreCase: partial.ignoreCase ?? DEFAULT_OPTIONS.ignoreCase,
    skipDetails: partial.skipDetails ?? DEFAULT_OPTIONS.skipDetails,
    insertAfter: partial.insertAfter,
    contents: partial.contents,
    skipTitle: partial.skipTitle ?? DEFAULT_OPTIONS.skipTitle,
    startMarker: partial.startMarker ?? DEFAULT_OPTIONS.startMarker,
    endMarker: partial.endMarker ?? DEFAULT_OPTIONS.endMarker,
  };
}

function assertOptions(options: TocOptions): void {
  for (const [label, level] of [
    ["minimum heading level", options.minLevel],
    ["maximum heading level", options.maxLevel],
  ] as const) {
    if (!Number.isInteger(level) || level < 1 || level > 6) {
      throw new TocError(`${label} must be an integer from 1 to 6`);
    }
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
  if (!isTocStyle(options.tocStyle)) {
    throw new TocError("table of contents style must be bullets or numbers");
  }
  if (!isBullet(options.bullet)) {
    throw new TocError("list marker must be -, *, +, or 1.");
  }
  compileInclude(options.include, options.ignoreCase);
  compileExclude(options.exclude, options.ignoreCase);
  if (options.minLevel > options.maxLevel) {
    throw new TocError("minimum heading level cannot be greater than maximum heading level");
  }
  if (options.insertAfter !== undefined && options.insertAfter.trim() === "") {
    throw new TocError("insert-after marker must not be empty");
  }
  if (options.contents !== undefined) {
    if (options.contents.trim() === "" || options.contents.includes("\n") || options.contents.includes("\r")) {
      throw new TocError("contents line must be a non-empty single line");
    }
    if (options.contents.trim() === options.startMarker || options.contents.trim() === options.endMarker) {
      throw new TocError("contents line must not match a table of contents marker");
    }
  }
  if (options.startMarker.trim() === "" || options.endMarker.trim() === "") {
    throw new TocError("table of contents markers must not be empty");
  }
  if (options.startMarker === options.endMarker) {
    throw new TocError("table of contents markers must be different");
  }
}

interface PreparedUpdate {
  options: TocOptions;
  region: Region | null;
  block: string[];
  markdown: string;
  headings: Heading[];
}

function prepareUpdate(source: string, partial: Partial<TocOptions>): PreparedUpdate {
  const options = resolveOptions(partial);
  assertOptions(options);
  const document = splitDocument(source);
  const scanned = scan(document.lines, options);
  const slugged = assignSlugs(scanned.items);
  const listed = slugged.filter((_heading, index) => !(options.skipDetails && scanned.items[index]?.inDetails === true));
  const headings = selectHeadings(listed, options);
  const indent = scanned.region === null ? "" : leadingWhitespace(document.lines[scanned.region.start] ?? "");
  const block = withIndent(indent, renderBlock(headings, options));
  const lines =
    scanned.region === null
      ? insertBlock(document.lines, scanned.insertAt, block)
      : replaceRegion(document.lines, scanned.region, block);
  return { options, region: scanned.region, block, markdown: joinDocument(document, lines), headings };
}

export function updateMarkdown(source: string, partial: Partial<TocOptions> = {}): UpdateResult {
  const prepared = prepareUpdate(source, partial);
  return { markdown: prepared.markdown, changed: prepared.markdown !== source, headings: prepared.headings };
}

export function stripMarkdown(source: string, partial: Partial<TocOptions> = {}): UpdateResult {
  const options = resolveOptions(partial);
  assertOptions(options);
  const document = splitDocument(source);
  const scanned = scan(document.lines, options);
  const headings = assignSlugs(scanned.items);
  if (scanned.region === null) {
    return { markdown: source, changed: false, headings };
  }
  const before = document.lines.slice(0, scanned.region.start);
  let after = document.lines.slice(scanned.region.end + 1);
  if (after[0] === "" && (before.length === 0 || before[before.length - 1] === "")) {
    after = after.slice(1);
  }
  const markdown = joinDocument(document, [...before, ...after]);
  return { markdown, changed: markdown !== source, headings };
}

export const CHECK_FORMATS = ["json", "markdown"] as const;

export type CheckFormat = (typeof CHECK_FORMATS)[number];

export function isCheckFormat(value: string): value is CheckFormat {
  return (CHECK_FORMATS as readonly string[]).includes(value);
}

export interface CheckReport {
  file: string;
  reason: "missing" | "mismatch";
  message: string;
  details: string[];
}

export function checkMarkdown(file: string, source: string, partial: Partial<TocOptions> = {}): CheckReport | undefined {
  const document = splitDocument(source);
  const prepared = prepareUpdate(source, partial);
  if (prepared.markdown === source) {
    return undefined;
  }
  const expected = tocEntries(prepared.block, prepared.options);
  if (prepared.region === null) {
    return {
      file,
      reason: "missing",
      message: "table of contents is missing",
      details: expected.map((line) => `missing entry: ${line}`),
    };
  }
  const actual = tocEntries(document.lines.slice(prepared.region.start, prepared.region.end + 1), prepared.options);
  return {
    file,
    reason: "mismatch",
    message: "table of contents does not match the headings",
    details: entryDiff(actual, expected, "entry", "table of contents whitespace differs"),
  };
}

export function checkIndex(file: string, before: string | undefined, after: string): CheckReport | undefined {
  if (before === after) {
    return undefined;
  }
  const expected = contentLines(after);
  if (before === undefined) {
    return {
      file,
      reason: "missing",
      message: "index is missing",
      details: expected.map((line) => `missing line: ${line}`),
    };
  }
  return {
    file,
    reason: "mismatch",
    message: "index does not match",
    details: entryDiff(contentLines(before), expected, "line", "index whitespace differs"),
  };
}

export function formatCheckReport(reports: readonly CheckReport[], format: CheckFormat): string {
  if (format === "json") {
    return `${JSON.stringify(reports, null, 2)}\n`;
  }
  if (reports.length === 0) {
    return "";
  }
  return `${reports
    .map((report) => {
      const lines = [`## ${report.file}`, "", report.message];
      if (report.details.length > 0) {
        lines.push("", ...report.details);
      }
      return lines.join("\n");
    })
    .join("\n\n")}\n`;
}

function tocEntries(lines: readonly string[], options: TocOptions): string[] {
  return lines
    .map((line) => line.trimEnd())
    .filter((line) => {
      const trimmed = line.trim();
      return trimmed !== "" && trimmed !== options.startMarker && trimmed !== options.endMarker;
    });
}

function contentLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== "");
}

function entryDiff(actual: readonly string[], expected: readonly string[], noun: "entry" | "line", blankMessage: string): string[] {
  const details: string[] = [];
  for (const op of editScript(actual, expected)) {
    if (op.type === "delete") {
      details.push(`unexpected ${noun}: ${op.line}`);
    } else if (op.type === "insert") {
      details.push(`missing ${noun}: ${op.line}`);
    }
  }
  if (details.length === 0) {
    details.push(blankMessage);
  }
  return details;
}

export interface LintIssue {
  /** 1-based line of the heading that failed. */
  line: number;
  rule: "empty-heading" | "skipped-heading-level" | "duplicate-heading" | "duplicate-title";
  message: string;
}

export interface LintReport extends LintIssue {
  file: string;
}

export interface LintSource {
  file: string;
  markdown: string;
}

const LINT_RULE_ORDER: Record<LintIssue["rule"], number> = {
  "empty-heading": 0,
  "skipped-heading-level": 1,
  "duplicate-heading": 2,
  "duplicate-title": 3,
};

export function lintDocuments(sources: readonly LintSource[], partial: Partial<TocOptions> = {}): LintReport[] {
  const options = resolveOptions(partial);
  assertOptions(options);
  const scanOptions = { ...options, insertAfter: undefined };
  const parsed = sources.map((source) => {
    const document = splitDocument(source.markdown);
    return { file: source.file, headings: scan(document.lines, scanOptions).items };
  });
  const duplicates = duplicateTitles(parsed);
  const reports: LintReport[] = [];
  parsed.forEach((file, index) => {
    const local = [...lintHeadings(file.headings), ...duplicateHeadings(file.headings)].map((issue) => ({
      file: file.file,
      ...issue,
    }));
    local.push(...(duplicates.get(index) ?? []));
    local.sort((left, right) => left.line - right.line || LINT_RULE_ORDER[left.rule] - LINT_RULE_ORDER[right.rule]);
    reports.push(...local);
  });
  return reports;
}

export function formatLintJson(issues: readonly LintReport[]): string {
  return `${JSON.stringify(issues, null, 2)}\n`;
}

export function fixSkippedHeadings(source: string, partial: Partial<TocOptions> = {}): string {
  const options = resolveOptions(partial);
  assertOptions(options);
  const document = splitDocument(source);
  const scanned = scan(document.lines, { ...options, insertAfter: undefined });
  const changes = adjustedLevels(scanned.items);
  if (changes.size === 0) {
    return source;
  }
  const lines = document.lines.map((line, index) => {
    const level = changes.get(index + 1);
    return level === undefined ? line : rewriteAtxLevel(line, level);
  });
  return joinDocument(document, lines);
}

function adjustedLevels(headings: readonly RawHeading[]): Map<number, number> {
  const changes = new Map<number, number>();
  let previous = 0;
  for (const heading of headings) {
    let level = heading.level;
    if (previous > 0 && level > previous + 1) {
      level = previous + 1;
      changes.set(heading.line, level);
    }
    previous = level;
  }
  return changes;
}

function rewriteAtxLevel(line: string, level: number): string {
  const match = /^( {0,3})#{1,6}(?=[ \t]|$)/.exec(line);
  if (match === null) {
    return line;
  }
  return `${match[1] ?? ""}${"#".repeat(level)}${line.slice(match[0].length)}`;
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

function duplicateHeadings(headings: readonly RawHeading[]): LintIssue[] {
  const groups = new Map<string, RawHeading[]>();
  for (const heading of headings) {
    if (heading.text.length === 0) {
      continue;
    }
    const group = groups.get(heading.text);
    if (group === undefined) {
      groups.set(heading.text, [heading]);
    } else {
      group.push(heading);
    }
  }
  const issues: LintIssue[] = [];
  for (const heading of headings) {
    const group = groups.get(heading.text);
    if (group === undefined || group.length < 2) {
      continue;
    }
    const also = group.filter((other) => other !== heading).map((other) => String(other.line));
    issues.push({
      line: heading.line,
      rule: "duplicate-heading",
      message: `duplicate heading: ${heading.text} (also ${also.join(", ")})`,
    });
  }
  return issues;
}

function duplicateTitles(files: readonly { file: string; headings: readonly RawHeading[] }[]): Map<number, LintReport[]> {
  const hits: Array<{ index: number; file: string; line: number; text: string }> = [];
  files.forEach((file, index) => {
    const title = file.headings.find((heading) => heading.level === 1);
    if (title !== undefined) {
      hits.push({ index, file: file.file, line: title.line, text: title.text });
    }
  });
  const groups = new Map<string, typeof hits>();
  for (const hit of hits) {
    const group = groups.get(hit.text);
    if (group === undefined) {
      groups.set(hit.text, [hit]);
    } else {
      group.push(hit);
    }
  }
  const extras = new Map<number, LintReport[]>();
  for (const hit of hits) {
    const group = groups.get(hit.text) ?? [];
    if (group.length < 2) {
      continue;
    }
    const also = group.filter((other) => other !== hit).map((other) => `${other.file}:${other.line}`);
    const label = hit.text.length === 0 ? "(empty)" : hit.text;
    const report: LintReport = {
      file: hit.file,
      line: hit.line,
      rule: "duplicate-title",
      message: `duplicate title: ${label} (also ${also.join(", ")})`,
    };
    const list = extras.get(hit.index);
    if (list === undefined) {
      extras.set(hit.index, [report]);
    } else {
      list.push(report);
    }
  }
  return extras;
}

export interface LinkFix {
  /** 1-based line of the link that was rewritten. */
  line: number;
  /** Fragment as it appeared, without the leading "#". */
  from: string;
  /** Heading anchor that replaced it, without the leading "#". */
  to: string;
}

export interface FixLinksResult {
  markdown: string;
  fixes: LinkFix[];
}

export function fixHeadingLinks(source: string, partial: Partial<TocOptions> = {}): FixLinksResult {
  const options = resolveOptions({ ...partial, insertAfter: undefined });
  assertOptions(options);
  const document = splitDocument(source);
  const scanned = scan(document.lines, options);
  const slugs = assignSlugs(scanned.items).map((heading) => heading.slug);
  const fixes: LinkFix[] = [];
  let inFence: { char: "`" | "~"; length: number } | null = null;
  let inComment = false;
  let inRegion = false;
  const frontEnd = frontMatterEnd(document.lines);
  const lines = document.lines.map((line, index) => {
    const trimmed = line.trim();
    if (inRegion) {
      if (trimmed === options.endMarker) {
        inRegion = false;
      }
      return line;
    }
    if (index < frontEnd) {
      return line;
    }
    if (inFence !== null) {
      if (isFenceClose(line, inFence)) {
        inFence = null;
      }
      return line;
    }
    const opened = fenceOpen(line);
    if (opened !== null) {
      inFence = opened;
      return line;
    }
    if (trimmed === options.startMarker) {
      inRegion = true;
      return line;
    }
    if (/^(?: {4,}|\t)/.test(line)) {
      return line;
    }
    const hidden = commentMask(line, inComment);
    inComment = hidden.inComment;
    if (hidden.mask.every(Boolean) && line.length > 0) {
      return line;
    }
    const rewritten = rewriteHeadingLinks(line, slugs, hidden.mask);
    for (const fix of rewritten.fixes) {
      fixes.push({ line: index + 1, from: fix.from, to: fix.to });
    }
    return rewritten.text;
  });
  return { markdown: joinDocument(document, lines), fixes };
}

function commentMask(line: string, inComment: boolean): { mask: boolean[]; inComment: boolean } {
  const mask = Array<boolean>(line.length).fill(false);
  let comment = inComment;
  let index = 0;
  while (index < line.length) {
    if (comment) {
      const end = line.indexOf("-->", index);
      const stop = end === -1 ? line.length : end + 3;
      for (let cursor = index; cursor < stop; cursor += 1) {
        mask[cursor] = true;
      }
      if (end === -1) {
        return { mask, inComment: true };
      }
      comment = false;
      index = end + 3;
      continue;
    }
    const start = line.indexOf("<!--", index);
    if (start === -1) {
      return { mask, inComment: false };
    }
    comment = true;
    index = start;
  }
  return { mask, inComment: comment };
}

function codeMask(line: string): boolean[] {
  const mask = Array<boolean>(line.length).fill(false);
  let index = 0;
  while (index < line.length) {
    if (line[index] !== "`") {
      index += 1;
      continue;
    }
    let length = 0;
    while (line[index + length] === "`") {
      length += 1;
    }
    const token = "`".repeat(length);
    const close = line.indexOf(token, index + length);
    const end = close === -1 ? line.length : close + length;
    for (let cursor = index; cursor < end; cursor += 1) {
      mask[cursor] = true;
    }
    index = end;
  }
  return mask;
}

function rewriteHeadingLinks(
  line: string,
  slugs: readonly string[],
  hidden: readonly boolean[],
): { text: string; fixes: Array<{ from: string; to: string }> } {
  const reference = rewriteReference(line, slugs);
  if (reference !== undefined) {
    return reference;
  }
  const code = codeMask(line);
  const fixes: Array<{ from: string; to: string }> = [];
  const replacements: Array<{ start: number; end: number; text: string }> = [];
  let index = 0;
  while (index < line.length) {
    if (line[index] !== "[" || hidden[index] === true || code[index] === true) {
      index += 1;
      continue;
    }
    const image = index > 0 && line[index - 1] === "!" && line[index - 2] !== "\\";
    const link = readInlineLink(line, index);
    if (link === undefined) {
      index += 1;
      continue;
    }
    if (!image) {
      const fragment = headingFragment(link.dest);
      const slug = fragment === undefined ? undefined : closestSlug(fragment, slugs);
      if (fragment !== undefined && slug !== undefined) {
        fixes.push({ from: fragment, to: slug });
        replacements.push({ start: link.fragmentStart, end: link.fragmentEnd, text: slug });
      }
    }
    index = link.end;
  }
  return { text: applyReplacements(line, replacements), fixes };
}

function rewriteReference(
  line: string,
  slugs: readonly string[],
): { text: string; fixes: Array<{ from: string; to: string }> } | undefined {
  const match = /^( {0,3}\[[^\]\n]+\]:[ \t]*)(<)?(#([^>\s]*))/.exec(line);
  if (match === null || match[1] === undefined || match[3] === undefined || match[4] === undefined) {
    return undefined;
  }
  const fragment = match[4];
  const slug = closestSlug(fragment, slugs);
  if (slug === undefined) {
    return { text: line, fixes: [] };
  }
  const hash = match[1].length + (match[2]?.length ?? 0);
  return {
    text: applyReplacements(line, [{ start: hash + 1, end: hash + 1 + fragment.length, text: slug }]),
    fixes: [{ from: fragment, to: slug }],
  };
}

function readInlineLink(
  line: string,
  start: number,
): { dest: string; fragmentStart: number; fragmentEnd: number; end: number } | undefined {
  let index = start + 1;
  let depth = 1;
  while (index < line.length && depth > 0) {
    if (line[index] === "\\") {
      index += 2;
      continue;
    }
    if (line[index] === "[") {
      depth += 1;
    } else if (line[index] === "]") {
      depth -= 1;
    }
    if (depth > 0) {
      index += 1;
    }
  }
  if (depth !== 0 || line[index] !== "]") {
    return undefined;
  }
  index += 1;
  if (line[index] !== "(") {
    return undefined;
  }
  index += 1;
  let dest = "";
  let destStart = index;
  if (line[index] === "<") {
    const close = line.indexOf(">", index + 1);
    if (close === -1) {
      return undefined;
    }
    dest = line.slice(index + 1, close);
    destStart = index + 1;
    index = close + 1;
  } else {
    destStart = index;
    while (index < line.length && line[index] !== ")" && !/\s/.test(line[index] ?? "")) {
      index += 1;
    }
    dest = line.slice(destStart, index);
  }
  while (index < line.length && /\s/.test(line[index] ?? "")) {
    index += 1;
  }
  const quote = line[index];
  if (quote === '"' || quote === "'") {
    index += 1;
    while (index < line.length && line[index] !== quote) {
      index += line[index] === "\\" ? 2 : 1;
    }
    if (line[index] !== quote) {
      return undefined;
    }
    index += 1;
  } else if (quote === "(") {
    index += 1;
    while (index < line.length && line[index] !== ")") {
      index += 1;
    }
    if (line[index] !== ")") {
      return undefined;
    }
    index += 1;
  }
  while (index < line.length && /\s/.test(line[index] ?? "")) {
    index += 1;
  }
  if (line[index] !== ")") {
    return undefined;
  }
  return { dest, fragmentStart: destStart + 1, fragmentEnd: destStart + dest.length, end: index + 1 };
}

function headingFragment(destination: string): string | undefined {
  if (!destination.startsWith("#") || destination.includes("/")) {
    return undefined;
  }
  return destination.slice(1);
}

function closestSlug(fragment: string, slugs: readonly string[]): string | undefined {
  const decoded = decodeFragment(fragment);
  if (slugs.includes(fragment) || slugs.includes(decoded)) {
    return undefined;
  }
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const slug of slugs) {
    const distance = levenshtein(decoded, slug);
    if (distance < bestDistance) {
      best = slug;
      bestDistance = distance;
    }
  }
  return best;
}

function decodeFragment(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

function levenshtein(left: string, right: string): number {
  const a = Array.from(left);
  const b = Array.from(right);
  let previous = Array.from({ length: b.length + 1 }, (_unused, index) => index);
  for (const row of a) {
    const next = [previous[0] === undefined ? 1 : previous[0] + 1];
    for (let column = 0; column < b.length; column += 1) {
      const cost = row === b[column] ? 0 : 1;
      const insert = (next[column] ?? 0) + 1;
      const remove = (previous[column + 1] ?? 0) + 1;
      const replace = (previous[column] ?? 0) + cost;
      next.push(Math.min(insert, remove, replace));
    }
    previous = next;
  }
  return previous[b.length] ?? 0;
}

function applyReplacements(line: string, replacements: readonly { start: number; end: number; text: string }[]): string {
  const ordered = [...replacements].sort((left, right) => right.start - left.start);
  let text = line;
  for (const replacement of ordered) {
    text = text.slice(0, replacement.start) + replacement.text + text.slice(replacement.end);
  }
  return text;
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

export function compileInclude(patterns: readonly string[], ignoreCase = false): RegExp[] {
  return compilePatterns(patterns, "include", ignoreCase);
}

export function compileExclude(patterns: readonly string[], ignoreCase = false): RegExp[] {
  return compilePatterns(patterns, "exclude", ignoreCase);
}

function compilePatterns(patterns: readonly string[], kind: "include" | "exclude", ignoreCase: boolean): RegExp[] {
  return patterns.map((pattern) => {
    if (pattern.length === 0) {
      throw new TocError(`${kind} pattern must not be empty`);
    }
    try {
      return new RegExp(pattern, ignoreCase ? "iu" : "u");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new TocError(`${kind} pattern is not a valid regular expression: ${pattern} (${detail})`);
    }
  });
}

function selectHeadings(headings: readonly Heading[], options: TocOptions): Heading[] {
  const included = compileInclude(options.include, options.ignoreCase);
  const excluded = compileExclude(options.exclude, options.ignoreCase);
  const titleIndex = options.skipTitle && headings[0]?.level === 1 ? 0 : -1;
  const leveled = headings.filter((heading, index) => {
    if (index === titleIndex) {
      return false;
    }
    if (heading.level < options.minLevel || heading.level > options.maxLevel) {
      return false;
    }
    if (included.length > 0 && !included.some((pattern) => pattern.test(heading.text))) {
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
  const entries = renderEntries(headings, options.bullet);
  const body: string[] = [];
  if (options.contents !== undefined) {
    body.push(options.contents);
    if (entries.length > 0) {
      body.push("");
    }
  }
  return [options.startMarker, ...body, ...entries, options.endMarker];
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
  const numbered = bullet === "1.";
  const gapWidth = numbered ? 3 : 2;
  return headings.map((heading) => {
    const depth = heading.level - minLevel;
    for (const key of [...counters.keys()]) {
      if (key > depth) {
        counters.delete(key);
      }
    }
    const number = (counters.get(depth) ?? 0) + 1;
    counters.set(depth, number);
    const marker = numbered ? `${number}.` : bullet;
    markerWidths[depth] = marker.length + 1;
    let columns = 0;
    for (let index = 0; index < depth; index += 1) {
      columns += markerWidths[index] ?? gapWidth;
    }
    const label = linkLabel(heading.text);
    return `${" ".repeat(columns)}${marker} [${label}](#${heading.slug})`;
  });
}

export interface IndexSource {
  /** Link target relative to the index, with forward slashes. */
  href: string;
  /** Used when the file has no heading to show. */
  fallbackLabel: string;
  markdown: string;
}

export function renderFolderIndex(
  sources: readonly IndexSource[],
  title: string,
  partial: Partial<TocOptions> = {},
): string {
  const options = resolveOptions(partial);
  assertOptions(options);
  const lines: string[] = [];
  let fileNumber = 0;
  for (const source of sources) {
    const described = updateMarkdown(source.markdown, { ...options, skipTitle: false, minDepth: 1 });
    const selected = updateMarkdown(source.markdown, options).headings;
    const titleHeading = described.headings[0];
    const label = titleHeading === undefined ? source.fallbackLabel : linkLabel(titleHeading.text);
    const nested =
      titleHeading === undefined ? selected : selected.filter((heading) => heading.line !== titleHeading.line);
    fileNumber += 1;
    const marker = options.bullet === "1." ? `${fileNumber}.` : options.bullet;
    lines.push(`${marker} [${label}](${source.href})`);
    const pad = " ".repeat(marker.length + 1);
    for (const line of renderEntries(nested, options.bullet)) {
      lines.push(`${pad}${line.replace(/\]\(#([^)]*)\)/g, (_match, slug: string) => `](${source.href}#${slug})`)}`);
    }
  }
  if (lines.length === 0) {
    return `# ${title}\n`;
  }
  return `# ${title}\n\n${lines.join("\n")}\n`;
}

function linkLabel(text: string): string {
  const label = text.length === 0 ? "(empty)" : text;
  return label.replace(/[\\[\]]/g, (character) => `\\${character}`);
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

function scan(lines: readonly string[], options: TocOptions): { items: RawHeading[]; region: Region | null; insertAt: number } {
  const frontEnd = frontMatterEnd(lines);
  const items: RawHeading[] = [];
  let region: Region | null = null;
  let regionStart: number | null = null;
  let insertAt: number | null = null;
  let markerAt: number | null = null;
  let inFence: { char: "`" | "~"; length: number } | null = null;
  let inComment = false;
  let detailsDepth = 0;
  let candidate: { parts: string[]; line: number } | null = null;

  const add = (level: number, text: string, line: number, after: number, inDetails: boolean): void => {
    items.push({ level, text, line, inDetails });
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
      candidate = null;
      continue;
    }
    if (trimmed === options.endMarker) {
      throw new TocError("closing table of contents marker without an opening marker");
    }
    const comment = nextCommentState(line, false);
    if (trimmed.startsWith("<!--")) {
      inComment = comment.inComment;
    }
    if (options.insertAfter !== undefined && trimmed === options.insertAfter && markerAt === null) {
      markerAt = index + 1;
    }
    if (comment.hidden || stripComments(line).trim() === "") {
      candidate = null;
      continue;
    }
    const inDetails = detailsDepth > 0;
    detailsDepth = nextDetailsDepth(detailsDepth, line);
    const atx = parseAtx(line);
    if (atx !== undefined) {
      add(atx.level, headingPlainText(atx.raw), index + 1, index + 1, inDetails);
      candidate = null;
      continue;
    }
    const underline = setextUnderline(line);
    if (candidate !== null && underline !== undefined) {
      add(underline, headingPlainText(candidate.parts.join(" ")), candidate.line, index + 1, inDetails);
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
  if (options.insertAfter !== undefined && region === null) {
    if (markerAt === null) {
      throw new TocError(`insert-after marker not found: ${options.insertAfter}`);
    }
    insertAt = markerAt;
  }
  return { items, region, insertAt: insertAt ?? frontEnd };
}

interface DiffOp {
  type: "equal" | "delete" | "insert";
  line: string;
}

export function unifiedDiff(filePath: string, before: string, after: string): string {
  if (before === after) {
    return "";
  }
  const body = formatHunks(editScript(splitDiffLines(before), splitDiffLines(after)), 3);
  return `--- ${filePath}\n+++ ${filePath}\n${body}`;
}

function splitDiffLines(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  return body.split("\n");
}

function editScript(before: readonly string[], after: readonly string[]): DiffOp[] {
  const rows = before.length;
  const columns = after.length;
  const lengths: number[][] = Array.from({ length: rows + 1 }, () => Array<number>(columns + 1).fill(0));
  for (let row = rows - 1; row >= 0; row -= 1) {
    const current = lengths[row];
    const next = lengths[row + 1];
    if (current === undefined || next === undefined) {
      continue;
    }
    for (let column = columns - 1; column >= 0; column -= 1) {
      current[column] =
        before[row] === after[column]
          ? (next[column + 1] ?? 0) + 1
          : Math.max(next[column] ?? 0, current[column + 1] ?? 0);
    }
  }
  const ops: DiffOp[] = [];
  let row = 0;
  let column = 0;
  while (row < rows && column < columns) {
    if (before[row] === after[column]) {
      ops.push({ type: "equal", line: before[row] ?? "" });
      row += 1;
      column += 1;
      continue;
    }
    if ((lengths[row + 1]?.[column] ?? 0) >= (lengths[row]?.[column + 1] ?? 0)) {
      ops.push({ type: "delete", line: before[row] ?? "" });
      row += 1;
    } else {
      ops.push({ type: "insert", line: after[column] ?? "" });
      column += 1;
    }
  }
  while (row < rows) {
    ops.push({ type: "delete", line: before[row] ?? "" });
    row += 1;
  }
  while (column < columns) {
    ops.push({ type: "insert", line: after[column] ?? "" });
    column += 1;
  }
  return ops;
}

function formatHunks(ops: readonly DiffOp[], context: number): string {
  const changes = ops.flatMap((op, index) => (op.type === "equal" ? [] : [index]));
  const firstChange = changes[0];
  if (firstChange === undefined) {
    return "";
  }
  const groups: Array<{ start: number; end: number }> = [];
  let groupStart = firstChange;
  let groupEnd = firstChange;
  for (const index of changes.slice(1)) {
    if (index - groupEnd <= context * 2) {
      groupEnd = index;
    } else {
      groups.push({ start: groupStart, end: groupEnd });
      groupStart = index;
      groupEnd = index;
    }
  }
  groups.push({ start: groupStart, end: groupEnd });

  let oldLine = 1;
  let newLine = 1;
  let cursor = 0;
  let rendered = "";
  for (const group of groups) {
    const from = Math.max(0, group.start - context);
    const to = Math.min(ops.length, group.end + context + 1);
    while (cursor < from) {
      const op = ops[cursor];
      if (op === undefined) {
        break;
      }
      if (op.type !== "insert") {
        oldLine += 1;
      }
      if (op.type !== "delete") {
        newLine += 1;
      }
      cursor += 1;
    }
    const hunkOldStart = oldLine;
    const hunkNewStart = newLine;
    const body: string[] = [];
    let oldCount = 0;
    let newCount = 0;
    while (cursor < to) {
      const op = ops[cursor];
      if (op === undefined) {
        break;
      }
      if (op.type === "equal") {
        body.push(` ${op.line}`);
        oldLine += 1;
        newLine += 1;
        oldCount += 1;
        newCount += 1;
      } else if (op.type === "delete") {
        body.push(`-${op.line}`);
        oldLine += 1;
        oldCount += 1;
      } else {
        body.push(`+${op.line}`);
        newLine += 1;
        newCount += 1;
      }
      cursor += 1;
    }
    rendered += `@@ -${hunkOldStart},${oldCount} +${hunkNewStart},${newCount} @@\n`;
    rendered += body.map((line) => `${line}\n`).join("");
  }
  return rendered;
}

function nextDetailsDepth(depth: number, line: string): number {
  const visible = stripComments(line).replace(/`+[^`]*`+/g, "");
  const tokens = visible.match(/<\/?details\b/gi) ?? [];
  let next = depth;
  for (const token of tokens) {
    if (token.startsWith("</")) {
      next = Math.max(0, next - 1);
    } else {
      next += 1;
    }
  }
  return next;
}

function frontMatterEnd(lines: readonly string[]): number {
  if (!/^---[ \t]*$/.test(lines[0] ?? "")) {
    return 0;
  }
  for (let index = 1; index < lines.length; index += 1) {
    if (/^---[ \t]*$/.test(lines[index] ?? "")) {
      return index + 1;
    }
  }
  return 0;
}

function nextCommentState(line: string, inComment: boolean): { inComment: boolean; hidden: boolean } {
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
  if (match === null || match[2] === undefined) {
    return undefined;
  }
  return { level: match[2].length, raw: stripAtxClosing(match[3] ?? "").trim() };
}

function stripAtxClosing(content: string): string {
  let end = content.length;
  while (end > 0 && (content[end - 1] === " " || content[end - 1] === "\t")) {
    end -= 1;
  }
  let hashStart = end;
  while (hashStart > 0 && content[hashStart - 1] === "#") {
    hashStart -= 1;
  }
  const before = hashStart === 0 ? undefined : content[hashStart - 1];
  if (hashStart < end && (hashStart === 0 || before === " " || before === "\t")) {
    end = hashStart;
    while (end > 0 && (content[end - 1] === " " || content[end - 1] === "\t")) {
      end -= 1;
    }
  }
  return content.slice(0, end);
}

function setextUnderline(line: string): 1 | 2 | undefined {
  const match = /^( {0,3})(=+|-+)[ \t]*$/.exec(line);
  if (match === null) {
    return undefined;
  }
  return (match[2] ?? "").startsWith("=") ? 1 : 2;
}

function isSetextContent(line: string): boolean {
  if (stripComments(line).trim() === "" || /^ {4,}/.test(line) || line.startsWith("\t")) {
    return false;
  }
  if (parseAtx(line) !== undefined || setextUnderline(line) !== undefined || fenceOpen(line) !== null) {
    return false;
  }
  if (/^( {0,3})>/.test(line) || /^( {0,3})[-*+]([ \t]|$)/.test(line)) {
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
      .replace(/(?<!\\)\*\*([^*]+)\*\*/g, "$1")
      .replace(/(?<!\\)\*([^*]+)\*/g, "$1")
      .replace(/~~([^~]+)~~/g, "$1");
    if (next === current) {
      return current;
    }
    current = next;
  }
  return current;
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

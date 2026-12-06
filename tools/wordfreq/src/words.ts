// Letter sequences. Apostrophes stay only when they sit between letters.
const APOSTROPHE_VARIANTS = /[\u2019\u02BC]/g;

function wordPattern(): RegExp {
  return /\p{L}[\p{L}\p{M}]*(?:['\u2019\u02BC]\p{L}[\p{L}\p{M}]*)*/gu;
}

function canonicalize(token: string): string {
  return token.normalize("NFC").replace(APOSTROPHE_VARIANTS, "'");
}

function normalizeForCount(token: string, ignoreCase: boolean): string {
  const canonical = canonicalize(token);
  if (!ignoreCase) {
    return canonical;
  }
  // Default lowercase leaves Greek final sigma (ς) distinct from σ.
  return canonical.toLowerCase().replaceAll("\u03C2", "\u03C3").normalize("NFC");
}

export interface WordFrequency {
  word: string;
  count: number;
}

export type FrequencySort = "alpha" | "count";

export interface CountOptions {
  ignoreCase?: boolean;
  stopwords?: readonly string[];
  top?: number;
  minLength?: number;
  sort?: FrequencySort;
  phrases?: number;
}

export function tokenize(text: string): string[] {
  return [...text.matchAll(wordPattern())].map((match) => canonicalize(match[0]));
}

function withoutComment(line: string): string {
  const hash = line.indexOf("#");
  if (hash === -1) {
    return line;
  }
  return line.slice(0, hash);
}

export function parseStopwordList(text: string): string[] {
  const words: string[] = [];
  const body = text.replace(/^\uFEFF/, "");
  for (const line of body.split(/\r?\n/)) {
    const trimmed = withoutComment(line).trim();
    if (trimmed === "") {
      continue;
    }
    words.push(...tokenize(trimmed));
  }
  return words;
}

function compareWords(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function assertNonNegativeInteger(name: string, value: number | undefined): void {
  if (value === undefined) {
    return;
  }
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${String(value)}`);
  }
}

function resolveSort(sort: FrequencySort | undefined): FrequencySort {
  const selected = sort ?? "count";
  if (selected !== "alpha" && selected !== "count") {
    throw new RangeError(`sort must be alpha or count, got ${String(selected)}`);
  }
  return selected;
}

function resolvePhraseSize(phrases: number | undefined): number {
  if (phrases === undefined) {
    return 1;
  }
  if (!Number.isSafeInteger(phrases) || phrases < 1) {
    throw new RangeError(`phrases must be a positive integer, got ${String(phrases)}`);
  }
  return phrases;
}

function wordPassesFilters(
  word: string,
  ignored: ReadonlySet<string>,
  minLength: number | undefined,
  segmenter: Intl.Segmenter | undefined,
): boolean {
  if (ignored.has(word)) {
    return false;
  }
  return (
    segmenter === undefined ||
    minLength === undefined ||
    characterLength(word, segmenter) >= minLength
  );
}

function characterLength(word: string, segmenter: Intl.Segmenter): number {
  return [...segmenter.segment(word)].length;
}

export interface FrequencyReport {
  rows: WordFrequency[];
  totalWords: number;
  uniqueWords: number;
}

export interface FrequencySummary {
  totalWords: number;
  uniqueWords: number;
  filesRead: number;
}

export function countFrequencies(
  texts: readonly string[],
  options: CountOptions = {},
): WordFrequency[] {
  return countFrequencyReport(texts, options).rows;
}

export function countFrequencyReport(
  texts: readonly string[],
  options: CountOptions = {},
): FrequencyReport {
  const ignoreCase = options.ignoreCase ?? false;
  const top = options.top;
  const minLength = options.minLength;
  const sort = resolveSort(options.sort);
  const phraseSize = resolvePhraseSize(options.phrases);
  assertNonNegativeInteger("top", top);
  assertNonNegativeInteger("minLength", minLength);
  const segmenter =
    minLength !== undefined && minLength > 0
      ? new Intl.Segmenter("en", { granularity: "grapheme" })
      : undefined;

  const providedStopwords: unknown = options.stopwords;
  if (typeof providedStopwords === "string") {
    throw new TypeError("stopwords must be an array of words");
  }

  const ignored = new Set<string>();
  for (const raw of options.stopwords ?? []) {
    const word = normalizeForCount(raw, ignoreCase);
    if (word.length > 0) {
      ignored.add(word);
    }
  }

  const counts = new Map<string, number>();
  for (const text of texts) {
    const words = tokenize(text).map((token) => normalizeForCount(token, ignoreCase));
    for (let start = 0; start <= words.length - phraseSize; start += 1) {
      const window = words.slice(start, start + phraseSize);
      if (!window.every((word) => wordPassesFilters(word, ignored, minLength, segmenter))) {
        continue;
      }
      const phrase = window.join(" ");
      counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
    }
  }

  const rows: WordFrequency[] = [...counts.entries()].map(([word, count]) => ({
    word,
    count,
  }));
  rows.sort((left, right) =>
    sort === "alpha"
      ? compareWords(left.word, right.word)
      : right.count - left.count || compareWords(left.word, right.word),
  );
  const totalWords = rows.reduce((sum, row) => sum + row.count, 0);
  return {
    rows: top === undefined ? rows : rows.slice(0, top),
    totalWords,
    uniqueWords: rows.length,
  };
}

export function formatFrequencies(rows: readonly WordFrequency[]): string {
  return rows.map((row) => `${row.word}\t${row.count}\n`).join("");
}

export function formatFrequenciesJson(rows: readonly WordFrequency[]): string {
  return `${JSON.stringify(rows, null, 2)}\n`;
}

function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export function formatFrequenciesCsv(rows: readonly WordFrequency[]): string {
  const lines = ["word,count", ...rows.map((row) => `${csvField(row.word)},${row.count}`)];
  return `${lines.join("\n")}\n`;
}

export function formatSummary(summary: FrequencySummary): string {
  return `total words: ${summary.totalWords}\nunique words: ${summary.uniqueWords}\nfiles read: ${summary.filesRead}\n`;
}

export function appendSummary(table: string, summary: string): string {
  if (table.length === 0) {
    return summary;
  }
  return `${table}\n${summary}`;
}

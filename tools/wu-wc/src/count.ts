import { Buffer } from "node:buffer";

// Lines are newline characters (U+000A) only.
// Words are runs of characters that are not Unicode whitespace.
// Characters are Unicode code points, not UTF-16 code units or graphemes.
// Bytes are the UTF-8 length of the same text.

const WHITESPACE = /\s/u;

export interface TextCounts {
  lines: number;
  words: number;
  chars: number;
}

export function countText(text: string): TextCounts {
  if (typeof text !== "string") {
    throw new TypeError(`text must be a string, got ${typeof text}`);
  }

  let lines = 0;
  let words = 0;
  let chars = 0;
  let inWord = false;
  for (const char of text) {
    chars += 1;
    if (char === "\n") {
      lines += 1;
    }
    if (WHITESPACE.test(char)) {
      inWord = false;
      continue;
    }
    if (!inWord) {
      words += 1;
      inWord = true;
    }
  }
  return { lines, words, chars };
}

export function countBytes(text: string): number {
  if (typeof text !== "string") {
    throw new TypeError(`text must be a string, got ${typeof text}`);
  }
  return Buffer.byteLength(text, "utf8");
}

export function sumCounts(counts: readonly TextCounts[]): TextCounts {
  let lines = 0;
  let words = 0;
  let chars = 0;
  for (const count of counts) {
    lines += count.lines;
    words += count.words;
    chars += count.chars;
  }
  return { lines, words, chars };
}

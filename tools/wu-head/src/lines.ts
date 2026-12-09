// A trailing newline does not create an extra empty line. A blank line in the
// middle is kept. CR LF and bare CR are treated as line breaks.
export function splitLines(text: string): string[] {
  if (text === "") return [];
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const lines = normalized.split("\n");
  if (normalized.endsWith("\n")) lines.pop();
  return lines;
}

export interface SelectedLine {
  /** 1-based index in the original file. */
  number: number;
  text: string;
}

// `count` is a validated non-negative integer. Zero selects nothing.
export function selectLines(text: string, count: number, tail: boolean): SelectedLine[] {
  const lines = splitLines(text);
  if (count <= 0) return [];
  const start = tail ? Math.max(0, lines.length - count) : 0;
  const end = tail ? lines.length : Math.min(lines.length, count);
  return lines.slice(start, end).map((text, index) => ({
    number: start + index + 1,
    text,
  }));
}

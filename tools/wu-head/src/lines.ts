// A trailing newline does not create an extra empty line. A blank line in the
// middle is kept. CR LF and bare CR are treated as line breaks.
export function splitLines(text: string): string[] {
  if (text === "") return [];
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const lines = normalized.split("\n");
  if (normalized.endsWith("\n")) lines.pop();
  return lines;
}

// `count` is a validated non-negative integer. Zero prints nothing.
// Tail uses slice, so a count of zero must be handled before `-0` collapses to `0`.
export function selectLines(text: string, count: number, tail: boolean): string[] {
  const lines = splitLines(text);
  if (count <= 0) return [];
  if (count >= lines.length) return lines;
  return tail ? lines.slice(-count) : lines.slice(0, count);
}

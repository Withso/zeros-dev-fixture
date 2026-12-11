export interface SlugifyOptions {
  separator?: string;
  maxLength?: number;
  keepCase?: boolean;
  noAnd?: boolean;
  stripStopwords?: boolean;
  maxWords?: number;
}

const STOPWORDS = new Set(["a", "an", "the", "and", "or", "of", "in", "on", "at", "to", "for", "with"]);

function dropStopwords(words: string[]): string[] {
  const kept = words.filter((w) => !STOPWORDS.has(w.toLowerCase()));
  return kept.length > 0 ? kept : words;
}

export function slugify(input: string, options: SlugifyOptions = {}): string {
  const sep = options.separator ?? "-";
  const base = input.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const words = (options.keepCase ? base : base.toLowerCase())
    .replace(/&/g, options.noAnd ? " " : " and ")
    .replace(/[^a-zA-Z0-9]+/g, sep === "" ? "" : " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let kept = options.stripStopwords ? dropStopwords(words) : words;
  if (options.maxWords !== undefined) kept = kept.slice(0, options.maxWords);
  let slug = kept.join(sep);
  if (options.maxLength !== undefined && slug.length > options.maxLength) {
    slug = slug.slice(0, options.maxLength);
    if (sep) {
      while (slug.endsWith(sep)) slug = slug.slice(0, -sep.length);
    }
  }
  return slug;
}

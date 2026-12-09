export interface SlugifyOptions {
  separator?: string;
  maxLength?: number;
  keepCase?: boolean;
  noAnd?: boolean;
}

export function slugify(input: string, options: SlugifyOptions = {}): string {
  const sep = options.separator ?? "-";
  const base = input.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  let slug = (options.keepCase ? base : base.toLowerCase())
    .replace(/&/g, options.noAnd ? " " : " and ")
    .replace(/[^a-zA-Z0-9]+/g, sep === "" ? "" : " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join(sep);
  if (options.maxLength !== undefined && slug.length > options.maxLength) {
    slug = slug.slice(0, options.maxLength);
    if (sep) {
      while (slug.endsWith(sep)) slug = slug.slice(0, -sep.length);
    }
  }
  return slug;
}

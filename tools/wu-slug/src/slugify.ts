export interface SlugifyOptions {
  separator?: string;
  maxLength?: number;
}

export function slugify(input: string, options: SlugifyOptions = {}): string {
  const sep = options.separator ?? "-";
  let slug = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, sep === "" ? "" : " ")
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

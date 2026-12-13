import { load } from "../store.ts";
import { formatItems, parseJsonOption } from "../output.ts";
import { nonblankText } from "../validation.ts";
import { parseSort, sortItems } from "../sort.ts";

export function search(args: string[], path: string, literalFrom = args.length): string {
  const sorted = parseSort(args, literalFrom);
  const { json, rest } = parseJsonOption(sorted.rest, sorted.literalFrom);
  const query = nonblankText(rest.join(" "), "Search text").toLowerCase();
  return formatItems(sortItems(load(path).items.filter(item => item.name.toLowerCase().includes(query)), sorted.key), json);
}

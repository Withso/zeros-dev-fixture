import { load } from "../store.ts";
import { table } from "../table.ts";
import { nonblankText } from "../validation.ts";

export function search(args: string[], path: string): string {
  const query = nonblankText(args.join(" "), "Search text").toLowerCase();
  return table(load(path).items.filter(item => item.name.toLowerCase().includes(query)));
}

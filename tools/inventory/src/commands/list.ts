import { load } from "../store.ts";
import { table } from "../table.ts";
import { argumentCount } from "../validation.ts";
import { parseSort, sortItems } from "../sort.ts";

export function list(args: string[], path: string, literalFrom = args.length): string {
  const { key, rest } = parseSort(args, literalFrom);
  argumentCount(rest, 0, 0, "list (no arguments)");
  return table(sortItems(load(path).items, key));
}

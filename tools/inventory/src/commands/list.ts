import { load } from "../store.ts";
import { table } from "../table.ts";
import { argumentCount } from "../validation.ts";

export function list(args: string[], path: string): string {
  argumentCount(args, 0, 0, "list (no arguments)");
  return table(load(path).items);
}

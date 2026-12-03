import { load } from "../store.ts";
import { table } from "../table.ts";
import { argumentCount, integer } from "../validation.ts";

export function lowStock(args: string[], path: string): string {
  argumentCount(args, 0, 1, "low-stock [threshold] (at most one threshold; default: 5)");
  const threshold = integer(args[0] ?? "5", "Threshold");
  return table(load(path).items.filter(item => item.quantity <= threshold));
}

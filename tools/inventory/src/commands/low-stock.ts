import { load } from "../store.ts";
import { formatItems, parseJsonOption } from "../output.ts";
import { argumentCount, integer } from "../validation.ts";

export function lowStock(args: string[], path: string, literalFrom = args.length): string {
  const { json, rest } = parseJsonOption(args, literalFrom);
  argumentCount(rest, 0, 1, "low-stock [threshold] (at most one threshold; default: 5)");
  const threshold = integer(rest[0] ?? "5", "Threshold");
  return formatItems(load(path).items.filter(item => item.quantity <= threshold), json);
}

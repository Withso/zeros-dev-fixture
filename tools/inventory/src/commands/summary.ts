import { load } from "../store.ts";
import { argumentCount, integer, UsageError } from "../validation.ts";
import { formatJson } from "../output.ts";

export function summary(args: string[], path: string, literalFrom = args.length): string {
  let json = false;
  const positional: string[] = [];
  args.forEach((arg, index) => {
    if (index < literalFrom && arg === "--json") {
      if (json) throw new UsageError("--json may only be specified once.");
      json = true;
    } else if (index < literalFrom && arg.startsWith("--")) {
      throw new UsageError(`Unknown summary option ${JSON.stringify(arg)}. Use summary [threshold] [--json].`);
    } else positional.push(arg);
  });
  argumentCount(positional, 0, 1, "summary [threshold] [--json] (default threshold: 5)");
  const threshold = integer(positional[0] ?? "5", "Threshold");
  const { items } = load(path);
  let totalQuantity = 0;
  let lowStockCount = 0;
  for (const item of items) {
    if (item.quantity > Number.MAX_SAFE_INTEGER - totalQuantity) {
      throw new Error(`Total quantity exceeds the maximum safe integer (${Number.MAX_SAFE_INTEGER}); cannot report an exact numeric total.`);
    }
    totalQuantity += item.quantity;
    if (item.quantity <= threshold) lowStockCount++;
  }
  const result = { totalSkus: items.length, totalQuantity, lowStockCount, threshold };
  if (json) return formatJson(result);
  return `Total SKUs: ${result.totalSkus}\nTotal quantity: ${totalQuantity}\nLow stock (quantity <= ${threshold}): ${lowStockCount}`;
}

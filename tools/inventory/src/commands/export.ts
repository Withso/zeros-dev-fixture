import { formatCsv } from "../csv.ts";
import { load } from "../store.ts";
import { argumentCount } from "../validation.ts";

export function exportCsv(args: string[], path: string): string {
  argumentCount(args, 0, 0, "export (no arguments; redirect stdout to a CSV file)");
  const items = load(path).items;
  if (items.some(item => item.sku !== undefined)) {
    return formatCsv([
      ["sku", "name", "quantity"],
      ...items.map(item => [item.sku ?? "", item.name, String(item.quantity)]),
    ]);
  }
  return formatCsv([
    ["name", "quantity"],
    ...items.map(item => [item.name, String(item.quantity)]),
  ]);
}

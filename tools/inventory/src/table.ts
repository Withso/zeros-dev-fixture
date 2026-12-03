import type { Item } from "./store.ts";

export function table(items: Item[]): string {
  if (!items.length) return "No items.";
  const rows = [["ID", "Quantity", "Name"], ...items.map(item => [String(item.id), String(item.quantity), item.name.replace(/[\r\n\t]/g, " ")])];
  const widths = [0, 0];
  for (const row of rows) {
    for (let i = 0; i < widths.length; i++) widths[i] = Math.max(widths[i], row[i].length);
  }
  return rows.map(row => row.map((cell, i) => i < 2 ? cell.padEnd(widths[i]) : cell).join("  ")).join("\n");
}

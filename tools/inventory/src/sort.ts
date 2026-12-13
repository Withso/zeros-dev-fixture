import type { Item } from "./store.ts";
import { UsageError } from "./validation.ts";

export type SortKey = "sku" | "name" | "quantity";

export function parseSort(args: string[], literalFrom = args.length): { key?: SortKey; rest: string[]; literalFrom: number } {
  let key: SortKey | undefined;
  const rest: string[] = [];
  let remainingLiteralFrom = 0;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (i >= literalFrom || (arg !== "--sort" && !arg.startsWith("--sort="))) {
      rest.push(arg);
      if (i < literalFrom) remainingLiteralFrom++;
      continue;
    }
    if (key !== undefined) throw new UsageError("--sort may only be specified once.");
    if (arg === "--sort" && (i + 1 >= args.length || i + 1 >= literalFrom)) {
      throw new UsageError("--sort requires a key: sku, name, or quantity.");
    }
    const value = arg === "--sort" ? args[++i] : arg.slice(7);
    if (value !== "sku" && value !== "name" && value !== "quantity") {
      throw new UsageError(`Invalid sort key ${JSON.stringify(value)}. Choose sku, name, or quantity.`);
    }
    key = value;
  }
  return { key, rest, literalFrom: remainingLiteralFrom };
}

export function sortItems(items: readonly Item[], key?: SortKey): Item[] {
  if (key === undefined) return [...items];
  return [...items].sort((a, b) => {
    let order: number;
    if (key === "quantity") order = a.quantity - b.quantity;
    else {
      const left = a[key];
      const right = b[key];
      // Missing SKUs follow all defined SKUs. String comparison deliberately
      // avoids localeCompare so results do not depend on host locale settings.
      if (left === undefined) order = right === undefined ? 0 : 1;
      else if (right === undefined) order = -1;
      else order = left < right ? -1 : left > right ? 1 : 0;
    }
    return order || a.id - b.id;
  });
}

import type { Item } from "./store.ts";
import { table } from "./table.ts";
import { UsageError } from "./validation.ts";

export function formatJson(value: object): string {
  return JSON.stringify(value, null, 2);
}

export function formatItems(items: Item[], json: boolean): string {
  return json ? formatJson(items) : table(items);
}

export function parseJsonOption(args: string[], literalFrom = args.length): {
  json: boolean; rest: string[]; literalFrom: number;
} {
  let json = false;
  const rest: string[] = [];
  let remainingLiteralFrom = 0;
  args.forEach((arg, index) => {
    if (index < literalFrom && arg === "--json") {
      if (json) throw new UsageError("--json may only be specified once.");
      json = true;
    } else {
      if (index < literalFrom && arg.startsWith("--json=")) {
        throw new UsageError("--json does not accept a value; use --json alone.");
      }
      rest.push(arg);
      if (index < literalFrom) remainingLiteralFrom++;
    }
  });
  return { json, rest, literalFrom: remainingLiteralFrom };
}

import { load, save } from "../store.ts";
import { argumentCount, integer, UsageError } from "../validation.ts";

export function adjust(args: string[], path: string): string {
  argumentCount(args, 2, 2, "adjust <id> <delta> (e.g. adjust 1 +5 or adjust 1 -2)");
  const id = integer(args[0], "ID", 1);
  const delta = Number(args[1]);
  if (!/^[+-]?\d+$/.test(args[1]) || !Number.isSafeInteger(delta)) {
    throw new UsageError(`Delta must be a whole number from ${-Number.MAX_SAFE_INTEGER} to ${Number.MAX_SAFE_INTEGER}; received ${JSON.stringify(args[1])}.`);
  }
  const data = load(path);
  const item = data.items.find(item => item.id === id);
  if (!item) throw new Error(`No item with ID ${id}.`);
  const before = item.quantity;
  if (delta < 0 && -delta > before) {
    throw new Error(`Cannot adjust #${id}: quantity would be negative (current: ${before}, delta: ${delta}).`);
  }
  if (delta > Number.MAX_SAFE_INTEGER - before) {
    throw new Error(`Cannot adjust #${id}: quantity would exceed ${Number.MAX_SAFE_INTEGER} (current: ${before}, delta: ${delta}).`);
  }
  if (delta !== 0) {
    item.quantity = before + delta;
    save(path, data);
  }
  return `Adjusted #${id}: ${item.name} (quantity: ${before} -> ${item.quantity})`;
}

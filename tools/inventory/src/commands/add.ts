import { load, save } from "../store.ts";
import { argumentCount, integer, nonblankText } from "../validation.ts";

export function add(args: string[], path: string): string {
  argumentCount(args, 2, 2, 'add <name> <quantity> (quote names containing spaces, e.g. add "Steel bolts" 4)');
  const name = nonblankText(args[0], "Item name");
  const quantity = integer(args[1], "Quantity");
  const data = load(path);
  if (data.nextId === Number.MAX_SAFE_INTEGER) throw new Error("No more item IDs are available.");
  const item = { id: data.nextId++, name, quantity };
  data.items.push(item);
  save(path, data);
  return `Added #${item.id}: ${item.name} (quantity: ${quantity})`;
}

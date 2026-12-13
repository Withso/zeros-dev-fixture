import { load, save } from "../store.ts";
import { argumentCount, integer } from "../validation.ts";

export function remove(args: string[], path: string): string {
  argumentCount(args, 1, 1, "remove <id> (one positive item ID)");
  const id = integer(args[0], "ID", 1);
  const data = load(path);
  const index = data.items.findIndex(item => item.id === id);
  if (index < 0) throw new Error(`No item with ID ${id}.`);
  const [item] = data.items.splice(index, 1);
  save(path, data);
  return `Removed #${id}: ${item.name}`;
}

import { load } from "../store.ts";
import { argumentCount } from "../validation.ts";

export function validate(args: string[], path: string): string {
  argumentCount(args, 0, 0, "validate (no arguments)");
  const { items } = load(path);
  return `Valid inventory: ${items.length} item${items.length === 1 ? "" : "s"}.`;
}

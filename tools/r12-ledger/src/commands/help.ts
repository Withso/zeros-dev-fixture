import { UsageError } from "../errors.ts";
import { USAGE } from "../usage.ts";

export function helpCommand(args: string[]): string {
  if (args.length > 0) throw new UsageError("help takes no arguments.");
  return USAGE;
}

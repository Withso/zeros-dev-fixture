import { splitFlag } from "../args.ts";
import { UsageError } from "../errors.ts";
import { parseEntryId } from "../validate/id.ts";

export interface ReverseInput {
  id: number;
  date?: string;
  description?: string;
}

export function parseReverseArgs(args: string[]): ReverseInput {
  let id: number | undefined;
  let date: string | undefined;
  let description: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      if (id !== undefined) throw new UsageError("reverse takes a single id.");
      id = parseEntryId(arg);
      continue;
    }
    const { flag, inline } = splitFlag(arg);
    if (flag === "--date") {
      const value = inline !== undefined ? inline : args[++i];
      if (value === undefined || value === "" || (inline === undefined && value.startsWith("--"))) {
        throw new UsageError("--date requires YYYY-MM-DD.");
      }
      if (date !== undefined) throw new UsageError("--date may only be given once.");
      date = value;
    } else if (flag === "--desc" || flag === "--description") {
      if (description !== undefined) throw new UsageError("description may only be given once.");
      if (inline !== undefined) {
        if (inline === "") throw new UsageError("--desc requires text.");
        description = inline;
      } else {
        const words: string[] = [];
        while (i + 1 < args.length && !args[i + 1].startsWith("--")) words.push(args[++i]);
        if (words.length === 0) throw new UsageError("--desc requires text.");
        description = words.join(" ");
      }
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  if (id === undefined) throw new UsageError("reverse requires an entry id.");
  return { id, date, description };
}

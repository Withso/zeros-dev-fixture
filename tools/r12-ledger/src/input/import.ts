import { UsageError } from "../errors.ts";
import { parseStorePath } from "../validate/paths.ts";

export function parseImportPath(args: string[]): string {
  if (args.length !== 1) throw new UsageError("import requires a CSV or JSON file.");
  return parseStorePath(args[0], "import");
}

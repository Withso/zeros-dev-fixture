import { UsageError } from "../errors.ts";
import { CONTROL } from "./text.ts";

export function parseStorePath(raw: string, label: string): string {
  if (typeof raw !== "string") throw new UsageError(`${label} requires a path.`);
  const path = raw.trim();
  if (path === "" || path.startsWith("--")) throw new UsageError(`${label} requires a path.`);
  if (CONTROL.test(path)) throw new UsageError(`${label} cannot contain control characters.`);
  return path;
}

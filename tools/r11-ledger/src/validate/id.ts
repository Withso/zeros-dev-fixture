import { UsageError } from "../errors.ts";

export function parseEntryId(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw)) throw new UsageError(`Invalid id "${raw}". Use a positive integer.`);
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || String(id) !== raw) {
    throw new UsageError(`Invalid id "${raw}". Use a positive integer.`);
  }
  return id;
}

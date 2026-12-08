import { UsageError } from "../errors.ts";
import { renderTable } from "../format.ts";
import { load } from "../store.ts";

export function tagsCommand(args: string[], path: string): string {
  if (args.length > 0) throw new UsageError("tags takes no arguments.");
  const counts = new Map<string, number>();
  for (const entry of load(path).entries) {
    for (const tag of entry.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  if (counts.size === 0) return "No tags.";
  const rows = [...counts.entries()].sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
  return renderTable(
    ["Tag", "Entries"],
    rows.map(([tag, count]) => [tag, String(count)]),
    ["left", "right"],
  );
}

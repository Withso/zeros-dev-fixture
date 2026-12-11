import { formatReport } from "../format.ts";
import { parseReportMonth } from "../input/options.ts";
import { load } from "../store.ts";
import { hasTags, takeTags } from "../tags.ts";

export function reportCommand(args: string[], path: string): string {
  const tagged = takeTags(args);
  const month = parseReportMonth(tagged.rest);
  const data = load(path);
  const entries = tagged.tags.length === 0
    ? data.entries
    : data.entries.filter((entry) => hasTags(entry, tagged.tags));
  return formatReport(month, entries, tagged.tags);
}

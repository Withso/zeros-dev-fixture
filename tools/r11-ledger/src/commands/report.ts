import { formatReport } from "../format.ts";
import { parseReportMonth } from "../input/options.ts";
import { load } from "../store.ts";

export function reportCommand(args: string[], path: string): string {
  const month = parseReportMonth(args);
  return formatReport(month, load(path).entries);
}

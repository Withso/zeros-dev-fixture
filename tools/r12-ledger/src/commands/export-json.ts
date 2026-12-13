import { optionValue } from "../args.ts";
import { UsageError } from "../errors.ts";
import { formatLedgerJson, selectLedger } from "../export-json.ts";
import { load } from "../store.ts";
import { parseDate } from "../validate/dates.ts";

export function exportJsonCommand(args: string[], path: string): string {
  let since: string | undefined;
  let until: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--since" || arg.startsWith("--since=")) {
      const { value, next } = optionValue(args, i, "--since", "--since requires YYYY-MM-DD.");
      if (since !== undefined) throw new UsageError("--since may only be given once.");
      since = parseDate(value);
      i = next;
    } else if (arg === "--until" || arg.startsWith("--until=")) {
      const { value, next } = optionValue(args, i, "--until", "--until requires YYYY-MM-DD.");
      if (until !== undefined) throw new UsageError("--until may only be given once.");
      until = parseDate(value);
      i = next;
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  if (since !== undefined && until !== undefined && since > until) {
    throw new UsageError("--since cannot be after --until.");
  }
  return formatLedgerJson(selectLedger(load(path), since, until));
}

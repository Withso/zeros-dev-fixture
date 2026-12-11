import { formatBalance } from "../format.ts";
import { parseAsOf } from "../input/options.ts";
import { trialBalance } from "../ledger.ts";
import { load } from "../store.ts";

export function balanceCommand(args: string[], path: string): string {
  const asOf = parseAsOf(args);
  const trial = trialBalance(load(path).entries, asOf);
  const empty = asOf === undefined ? "No entries." : `No entries on or before ${asOf}.`;
  return formatBalance(trial, empty);
}

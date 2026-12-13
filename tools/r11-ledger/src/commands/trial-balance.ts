import { formatDetailedTrial } from "../format.ts";
import { parseTrialDate } from "../input/trial-balance.ts";
import { detailedTrialBalance } from "../ledger.ts";
import { load } from "../store.ts";

export function trialBalanceCommand(args: string[], path: string): string {
  const asOf = parseTrialDate(args);
  const trial = detailedTrialBalance(load(path).entries, asOf);
  return formatDetailedTrial(trial, `No entries on or before ${asOf}.`);
}

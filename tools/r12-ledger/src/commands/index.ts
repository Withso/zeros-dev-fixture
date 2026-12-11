import { accountCommand } from "./account.ts";
import { auditCommand } from "./audit.ts";
import { addCommand } from "./add.ts";
import { balanceCommand } from "./balance.ts";
import { budgetCommand } from "./budget.ts";
import { closePeriodCommand } from "./close-period.ts";
import { exportCommand } from "./export.ts";
import { exportJsonCommand } from "./export-json.ts";
import { findCommand } from "./find.ts";
import { importCommand } from "./import.ts";
import { reconcileCommand } from "./reconcile.ts";
import { recurringCommand } from "./recurring.ts";
import { reportCommand } from "./report.ts";
import { reverseCommand } from "./reverse.ts";
import { statsCommand } from "./stats.ts";
import { tagsCommand } from "./tags.ts";
import { trialBalanceCommand } from "./trial-balance.ts";

export const ledgerCommands = {
  account: accountCommand,
  audit: auditCommand,
  add: addCommand,
  balance: balanceCommand,
  budget: budgetCommand,
  "close-period": closePeriodCommand,
  report: reportCommand,
  export: exportCommand,
  "export-json": exportJsonCommand,
  find: findCommand,
  import: importCommand,
  reverse: reverseCommand,
  stats: statsCommand,
  reconcile: reconcileCommand,
  recurring: recurringCommand,
  tags: tagsCommand,
  "trial-balance": trialBalanceCommand,
} as const;

export type LedgerCommandName = keyof typeof ledgerCommands;

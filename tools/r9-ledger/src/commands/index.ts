import { addCommand } from "./add.ts";
import { auditCommand } from "./audit.ts";
import { balanceCommand } from "./balance.ts";
import { budgetCommand } from "./budget.ts";
import { closePeriodCommand } from "./close-period.ts";
import { exportCommand } from "./export.ts";
import { importCommand } from "./import.ts";
import { reconcileCommand } from "./reconcile.ts";
import { recurringCommand } from "./recurring.ts";
import { reportCommand } from "./report.ts";
import { statsCommand } from "./stats.ts";
import { tagsCommand } from "./tags.ts";

export const ledgerCommands = {
  add: addCommand,
  balance: balanceCommand,
  report: reportCommand,
  export: exportCommand,
  import: importCommand,
  budget: budgetCommand,
  recurring: recurringCommand,
  reconcile: reconcileCommand,
  "close-period": closePeriodCommand,
  stats: statsCommand,
  tags: tagsCommand,
  audit: auditCommand,
} as const;

export type LedgerCommandName = keyof typeof ledgerCommands;

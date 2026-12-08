import { addCommand } from "./add.ts";
import { balanceCommand } from "./balance.ts";
import { budgetCommand } from "./budget.ts";
import { exportCommand } from "./export.ts";
import { recurringCommand } from "./recurring.ts";
import { reportCommand } from "./report.ts";

export const ledgerCommands = {
  add: addCommand,
  balance: balanceCommand,
  report: reportCommand,
  export: exportCommand,
  budget: budgetCommand,
  recurring: recurringCommand,
} as const;

export type LedgerCommandName = keyof typeof ledgerCommands;

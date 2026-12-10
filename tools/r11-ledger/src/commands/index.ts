import { addCommand } from "./add.ts";
import { balanceCommand } from "./balance.ts";
import { exportCommand } from "./export.ts";
import { reportCommand } from "./report.ts";

export const ledgerCommands = {
  add: addCommand,
  balance: balanceCommand,
  report: reportCommand,
  export: exportCommand,
} as const;

export type LedgerCommandName = keyof typeof ledgerCommands;

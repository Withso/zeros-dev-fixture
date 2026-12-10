import { accountCommand } from "./account.ts";
import { addCommand } from "./add.ts";
import { balanceCommand } from "./balance.ts";
import { exportCommand } from "./export.ts";
import { importCommand } from "./import.ts";
import { reportCommand } from "./report.ts";
import { reverseCommand } from "./reverse.ts";

export const ledgerCommands = {
  account: accountCommand,
  add: addCommand,
  balance: balanceCommand,
  report: reportCommand,
  export: exportCommand,
  import: importCommand,
  reverse: reverseCommand,
} as const;

export type LedgerCommandName = keyof typeof ledgerCommands;

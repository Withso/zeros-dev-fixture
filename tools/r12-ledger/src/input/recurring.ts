import { splitFlag } from "../args.ts";
import { UsageError } from "../errors.ts";
import { buildPostings, parseDay, parseDescription, type PostingInput } from "../validate/index.ts";

export interface RecurringInput {
  day: number;
  description: string;
  postings: ReturnType<typeof buildPostings>;
}

export function parseRecurringAdd(args: string[]): RecurringInput {
  if (args.length === 0) {
    throw new UsageError("recurring add requires a day, a description, and balanced postings.");
  }
  if (!args[0].startsWith("-")) {
    if (args.length !== 5) {
      throw new UsageError(
        "recurring add requires <day> <description> <debit-account> <credit-account> <amount>.",
      );
    }
    const [day, description, debitAccount, creditAccount, amount] = args;
    return {
      day: parseDay(day),
      description: parseDescription(description),
      postings: buildPostings([
        { side: "debit", account: debitAccount, amount },
        { side: "credit", account: creditAccount, amount },
      ]),
    };
  }

  let day: number | undefined;
  let description: string | undefined;
  const parts: PostingInput[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) throw new UsageError(`Unexpected argument "${arg}".`);
    const { flag, inline } = splitFlag(arg);
    if (flag === "--day") {
      const value = inline !== undefined ? inline : args[++i];
      if (value === undefined || value === "" || (inline === undefined && value.startsWith("--"))) {
        throw new UsageError("--day requires a day from 1 to 31.");
      }
      if (day !== undefined) throw new UsageError("--day may only be given once.");
      day = parseDay(value);
    } else if (flag === "--desc" || flag === "--description") {
      if (description !== undefined) throw new UsageError("description may only be given once.");
      if (inline !== undefined) {
        if (inline === "") throw new UsageError("--desc requires text.");
        description = inline;
      } else {
        const words: string[] = [];
        while (i + 1 < args.length && !args[i + 1].startsWith("--")) words.push(args[++i]);
        if (words.length === 0) throw new UsageError("--desc requires text.");
        description = words.join(" ");
      }
    } else if (flag === "--debit" || flag === "--credit") {
      if (inline !== undefined) throw new UsageError(`${flag} requires an account and an amount.`);
      const account = args[++i];
      const amount = args[++i];
      if (
        account === undefined || account.startsWith("--") ||
        amount === undefined || amount.startsWith("--")
      ) {
        throw new UsageError(`${flag} requires an account and an amount.`);
      }
      parts.push({ side: flag === "--debit" ? "debit" : "credit", account, amount });
    } else {
      throw new UsageError(`Unexpected argument "${arg}".`);
    }
  }
  if (day === undefined) throw new UsageError("recurring add requires --day.");
  if (description === undefined) throw new UsageError("recurring add requires --desc.");
  return { day, description: parseDescription(description), postings: buildPostings(parts) };
}

export function parseRecurringId(raw: string | undefined): number {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    throw new UsageError("recurring remove requires a positive id.");
  }
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || String(id) !== raw) {
    throw new UsageError("recurring remove requires a positive id.");
  }
  return id;
}

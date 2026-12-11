export const USAGE = `Usage: r9-ledger [--file <path>] <command> [args]

Double-entry ledger stored as JSON. Every entry's debits equal its credits.

Commands:
  add <date> <description> <debit-account> <credit-account> <amount>
        Record one debit and one credit for the same amount
  add --date <YYYY-MM-DD> --desc <text> (--debit|--credit) <account> <amount> ... [--currency <CODE>] [--tag <tag>]
        Record a balanced entry with two or more postings (--description is an alias of --desc)
  balance [--as-of <YYYY-MM-DD>] [--rates <file>] [--tag <tag>]
        Show the trial balance, in the base currency when --rates is set
  report <YYYY-MM> [--rates <file>] [--tag <tag>]
        Show journal lines and account activity for a month (also: report --month <YYYY-MM>)
  export [--month <YYYY-MM>]
        Print postings as CSV
  import <file.csv>
        Append entries from a CSV file in the export format
  reconcile <account> <statement.csv> [--from <date>] [--to <date>]
        Compare one account with a bank statement and list unmatched lines
  close-period <YYYY-MM> [--rates <file>]
        Lock that month and carry its balances forward
  stats [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>] [--json] [--tag <tag>]
        Show per-account totals, averages, and largest entries for a date range
  tags
        List every tag and how many entries use it
  audit [--json]
        Check for unbalanced entries, duplicate ids, closed-period dates, and unknown accounts
  budget set <account> <YYYY-MM> <amount>
        Set one account's spending limit for a month
  budget remove <account> <YYYY-MM>
        Remove that monthly limit
  budget list [--month <YYYY-MM>]
        Show limits, spending, and status (also: budget)
  budget alerts [--month <YYYY-MM>]
        Show accounts that are near, at, or over their monthly limit
  recurring add monthly <start> <description> <debit-account> <credit-account> <amount> [--currency <CODE>]
        Store a monthly template anchored on that start date
  recurring add weekly <start> <description> <debit-account> <credit-account> <amount> [--currency <CODE>]
        Store a weekly template that repeats every 7 days from the start date
  recurring remove <id>
        Remove a stored template
  recurring list
        Show stored templates (also: recurring)
  recurring apply <YYYY-MM-DD>
        Post each due occurrence through that date, skipping ones already posted
  help
        Show this help (also: -h, --help)

Options:
  --file <path>   Ledger file (also --file=<path>). Overrides $R9_LEDGER_FILE.
                  Default: ~/.r9-ledger.json
  --              Stop parsing --file and treat later arguments as the command

Amounts are positive numbers with at most two decimal places. Dates are calendar
dates (YYYY-MM-DD). An entry has from 2 to 20 postings. JSON stores amounts as integer cents.
--currency sets the entry's currency. A rates file is JSON, {"base":"USD","rates":{"EUR":"1.10"}},
where one unit of the foreign currency equals that many units of the base. Entries with no
currency are already in the base currency. --tag may be repeated, and a comma separates
tags in one --tag. balance, report, and stats keep an entry only when it has every listed tag.`;

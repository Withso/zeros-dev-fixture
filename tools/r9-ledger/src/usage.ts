export const USAGE = `Usage: r9-ledger [--file <path>] <command> [args]

Double-entry ledger stored as JSON. Every entry's debits equal its credits.

Commands:
  add <date> <description> <debit-account> <credit-account> <amount>
        Record one debit and one credit for the same amount
  add --date <YYYY-MM-DD> --desc <text> (--debit|--credit) <account> <amount> ...
        Record a balanced entry with two or more postings (--description is an alias of --desc)
  balance [--as-of <YYYY-MM-DD>]
        Show the trial balance
  report <YYYY-MM>
        Show journal lines and account activity for a month (also: report --month <YYYY-MM>)
  export [--month <YYYY-MM>]
        Print postings as CSV
  import <file.csv>
        Append entries from a CSV file in the export format
  reconcile <account> <statement.csv> [--from <date>] [--to <date>]
        Compare one account with a bank statement and list unmatched lines
  close-period <YYYY-MM>
        Lock that month and carry its balances forward
  stats [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>] [--json]
        Show per-account totals, averages, and largest entries for a date range
  budget set <account> <YYYY-MM> <amount>
        Set one account's spending limit for a month
  budget remove <account> <YYYY-MM>
        Remove that monthly limit
  budget list [--month <YYYY-MM>]
        Show limits, spending, and status (also: budget)
  budget alerts [--month <YYYY-MM>]
        Show accounts that are near, at, or over their monthly limit
  recurring add monthly <start> <description> <debit-account> <credit-account> <amount>
        Store a monthly template anchored on that start date
  recurring add weekly <start> <description> <debit-account> <credit-account> <amount>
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
dates (YYYY-MM-DD). An entry has from 2 to 20 postings. JSON stores amounts as integer cents.`;

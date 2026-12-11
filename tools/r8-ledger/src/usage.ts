export const USAGE = `Usage: r8-ledger [--file <path>] <command> [args]

Double-entry ledger stored as JSON. Every entry's debits equal its credits.

Commands:
  add <date> <description> <debit-account> <credit-account> <amount>
        Record one debit and one credit for the same amount
  add --date <YYYY-MM-DD> --desc <text> (--debit|--credit) <account> <amount> ...
        Record a balanced entry with two or more postings (--description is an alias of --desc)
  balance [--as-of <YYYY-MM-DD>]
        Show the trial balance
  trial-balance <YYYY-MM-DD>
        List every account's total debits, credits, and balance as of that date
  report <YYYY-MM>
        Show journal lines and account activity for a month (also: report --month <YYYY-MM>)
  export [--month <YYYY-MM>]
        Print postings as CSV
  import <file.csv>
        Append entries from a CSV file in the export format
  budget set <account> <YYYY-MM> <amount>
        Set one account's spending limit for a month
  budget remove <account> <YYYY-MM>
        Remove that monthly limit
  budget list [--month <YYYY-MM>]
        Show limits, spending, and status (also: budget)
  budget alerts [--month <YYYY-MM>]
        Show accounts that are near, at, or over their monthly limit
  recurring add <day> <description> <debit-account> <credit-account> <amount>
        Store a monthly entry posted on that day (also --day/--desc/--debit/--credit)
  recurring remove <id>
        Remove a stored recurring entry
  recurring list
        Show stored recurring entries (also: recurring)
  recurring apply <YYYY-MM>
        Post each stored entry for that month once
  help
        Show this help (also: -h, --help)

Options:
  --file <path>   Ledger file (also --file=<path>). Overrides $R8_LEDGER_FILE.
                  Default: ~/.r8-ledger.json
  --              Stop parsing --file and treat later arguments as the command

Amounts are positive numbers with at most two decimal places. Dates are calendar
dates (YYYY-MM-DD). An entry has from 2 to 20 postings. JSON stores amounts as integer cents.`;

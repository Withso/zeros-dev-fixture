export const USAGE = `Usage: r12-ledger [--file <path>] <command> [args]

Double-entry ledger stored as JSON. Every entry's debits equal its credits.

Commands:
  add <date> <description> <debit-account> <credit-account> <amount>
        Record one debit and one credit for the same amount
  add --date <YYYY-MM-DD> --desc <text> (--debit|--credit) <account> <amount> ... [--tag <tag>]
        Record a balanced entry with two or more postings (--description is an alias of --desc)
  balance [--as-of <YYYY-MM-DD>] [--tag <tag>]
        Show the trial balance
  trial-balance <YYYY-MM-DD>
        Show gross debits, credits, and balance as of a date (also: trial-balance --as-of <YYYY-MM-DD>)
  stats [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>] [--json] [--tag <tag>]
        Summarize posting counts, totals, averages, and the largest posting
  account <name> [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>]
        Show one account's postings and running balance
  reconcile <account> <statement.csv> [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>]
        Match one account's postings to a bank statement
  find <text> [--account <name>] [--month <YYYY-MM>]
        Show entries whose description contains the text
  report <YYYY-MM> [--tag <tag>]
        Show journal lines and account activity for a month (also: report --month <YYYY-MM>)
  tags
        List tags and how many entries use each one
  close-period <YYYY-MM> [--equity <account>]
        Move that month's income and expense balances to equity and close the period
  export [--month <YYYY-MM>]
        Print postings as CSV
  export-json [--since <YYYY-MM-DD>] [--until <YYYY-MM-DD>]
        Print the ledger as JSON, optionally limited to an inclusive date range
  import <file.csv|file.json>
        Append entries from a CSV or JSON export
  reverse <id> [--date <YYYY-MM-DD>] [--desc <text>]
        Post a reversing entry for that id (--description is an alias of --desc)
  recurring add <day> <description> <debit-account> <credit-account> <amount>
        Store a monthly entry posted on that day (also --day/--desc/--debit/--credit)
  recurring remove <id>
        Remove a stored recurring entry
  recurring list
        Show stored recurring entries (also: recurring)
  recurring apply <YYYY-MM>
        Post each stored entry for that month once
  budget set <account> <YYYY-MM> <amount>
        Set one account's spending limit for a month
  budget remove <account> <YYYY-MM>
        Remove that monthly limit
  budget list [--month <YYYY-MM>]
        Show limits, spending, and status (also: budget)
  budget alerts [--month <YYYY-MM>]
        Show accounts that are near, at, or over their monthly limit
  audit [--json]
        Report unbalanced entries, duplicate ids, unknown accounts, and closed periods that no longer match
  help
        Show this help (also: -h, --help)

Options:
  --file <path>   Ledger file (also --file=<path>). Overrides $R12_LEDGER_FILE.
                  Default: ~/.r12-ledger.json
  --              Stop parsing --file and treat later arguments as the command

Amounts are positive numbers with at most two decimal places. Dates are calendar
dates (YYYY-MM-DD). An entry has from 2 to 20 postings. JSON stores amounts as integer cents.
--tag may be repeated, and a comma separates tags in one --tag. balance, report, and stats
keep an entry only when it has every listed tag.`;

# r12-ledger

A dependency-free TypeScript CLI for a double-entry ledger stored in a JSON file. Every journal entry has two or more postings, and its debits equal its credits. Requires Node.js 22.18 or newer. Node runs the TypeScript directly, with no install or build step.

From the repository root:

```sh
cd tools/r12-ledger
node src/cli.ts help
```

The examples below assume you are in `tools/r12-ledger` and `book.json` is a new file, so entry ids start at 1.

```sh
node src/cli.ts --file ./book.json add 2026-01-15 "January rent" Expenses:Rent Assets:Cash 1200
# Added #1: January rent (2026-01-15, 1200.00)
node src/cli.ts --file ./book.json balance
```

`balance` prints a trial balance. A net debit appears in the Debit column and a net credit appears in the Credit column. The two totals are equal.

```text
Account          Debit   Credit
-------------  -------  -------
Assets:Cash             1200.00
Expenses:Rent  1200.00
-------------  -------  -------
Total          1200.00  1200.00
```

## Record entries

The positional form records one debit and one credit for the same amount:

```text
add <date> <description> <debit-account> <credit-account> <amount>
```

Quote a description that contains spaces. The date is a real calendar date, `YYYY-MM-DD`. The amount is a positive number with at most two decimal places, such as `1200`, `3.75`, or `0.10`.

A split entry uses flags. `--desc` (alias `--description`) collects words until the next flag. `--debit` and `--credit` each take an account and an amount, and the entry needs at least two postings whose debits equal its credits.

```sh
node src/cli.ts --file ./payroll.json add \
  --date 2026-03-02 --desc Payroll \
  --debit Expenses:Wages 3000 \
  --debit Expenses:Taxes 450.25 \
  --credit Liabilities:Payable 200 \
  --credit Assets:Cash 3250.25
# Added #1: Payroll (2026-03-02, 3450.25)
```

Postings are stored in the order you give them. `--date=2026-03-02` and `--desc=Payroll` are accepted when the value is a single argument. `--debit` and `--credit` do not take an `=` value. `--tag` may be repeated, and a comma separates tags in one `--tag`. The success line lists the tags in brackets. `tags` lists each tag and how many entries use it. `balance`, `report`, and `stats` accept `--tag` and keep an entry only when it has every listed tag.

Account names are case-sensitive. `Assets:Cash` and `assets:cash` are different accounts. Names may contain spaces, colons, and commas. Spaces around a colon are removed, so `Assets: Cash` is stored as `Assets:Cash`. A space inside a segment stays. A prefix such as `Assets`, `Liabilities`, `Equity`, `Income`, or `Expenses` is a convention the CLI does not enforce. An account is created by posting to it.

Spending before an opening entry leaves cash with a credit balance. The worked example debits `Assets:Cash` and credits `Equity:Opening` first, so later payments leave cash in the Debit column.

## A worked example

On a new file:

```sh
node src/cli.ts --file ./year.json add 2026-01-01 "Opening balance" Assets:Cash Equity:Opening 5000
node src/cli.ts --file ./year.json add 2026-01-15 "January rent" Expenses:Rent Assets:Cash 1200
node src/cli.ts --file ./year.json add 2026-01-31 "Consulting" Assets:Cash Income:Services 500.50
node src/cli.ts --file ./year.json add 2026-02-01 "Coffee" Expenses:Meals Assets:Cash 3.75
node src/cli.ts --file ./year.json balance
```

```text
Account            Debit   Credit
---------------  -------  -------
Assets:Cash      4296.75
Equity:Opening            5000.00
Expenses:Meals      3.75
Expenses:Rent    1200.00
Income:Services            500.50
---------------  -------  -------
Total            5500.50  5500.50
```

Cash received 5000.00 and 500.50, and paid 1200.00 and 3.75, so its debit balance is 4296.75. Accounts that net to zero are omitted. Debiting and crediting the same account for the same amount leaves `No open balances.`

`--as-of` includes entries on that date and leaves later entries out:

```sh
node src/cli.ts --file ./year.json balance --as-of 2026-01-31
```

```text
Account            Debit   Credit
---------------  -------  -------
Assets:Cash      4300.50
Equity:Opening            5000.00
Expenses:Rent    1200.00
Income:Services            500.50
---------------  -------  -------
Total            5500.50  5500.50
```

An empty ledger prints `No entries.` If nothing falls on or before the date, `--as-of 2025-12-31` prints `No entries on or before 2025-12-31.`

## Trial balance

`trial-balance <YYYY-MM-DD>` lists every account that has activity on or before that date. Each row shows the sum of its debits, the sum of its credits, and the balance. A debit balance ends in `DR`. A credit balance ends in `CR`. An account that nets to zero stays on the report with balance `0.00`. The date is inclusive. `trial-balance --as-of 2026-01-31` is the same command. It does not create or rewrite the ledger.

```sh
node src/cli.ts --file ./year.json trial-balance 2026-01-31
```

```text
Account           Debits  Credits     Balance
---------------  -------  -------  ----------
Assets:Cash      5500.50  1200.00  4300.50 DR
Equity:Opening      0.00  5000.00  5000.00 CR
Expenses:Rent    1200.00     0.00  1200.00 DR
Income:Services     0.00   500.50   500.50 CR
---------------  -------  -------  ----------
Total            6700.50  6700.50        0.00
```

That date includes the January opening, rent, and consulting entries, and leaves out the February coffee purchase. The Debits and Credits totals are equal.

## Reconcile

`reconcile <account> <statement.csv>` matches that account's postings to a bank statement. A match is the same date and the same amount. A positive statement amount is a debit, and a negative amount is a credit. The description is shown but not used for matching. `--from` and `--to` are inclusive and apply to both the ledger and the statement. Each statement row is used at most once.

```sh
node src/cli.ts --file ./year.json reconcile Assets:Cash ./bank.csv --from 2026-01-01 --to 2026-01-31
```

The statement header is `date,description,amount`. A fully matched account prints `Reconciled N lines. No unmatched entries.` Otherwise the command lists unmatched ledger postings and unmatched statement rows. `reconcile` does not create or rewrite the ledger.

## Stats

`stats` summarizes every account that has postings in an inclusive date range. Each row shows the posting count, the gross debits, the gross credits, the average posting amount, and the largest posting. The average rounds half up to the nearest cent. When two postings share the largest amount, the earlier one stays. `--from` and `--to` may be given alone. `--json` prints the same figures as JSON. `stats` does not create or rewrite the ledger.

```sh
node src/cli.ts --file ./year.json stats --from 2026-01-01 --to 2026-01-31
```

A range with no entries prints `No entries from 2026-03-01 to 2026-03-31.` An empty JSON result is `{ "accounts": [] }`.

## Report by month

`report <YYYY-MM>` lists the journal lines in that calendar month, then the gross debits and credits of each account. `report --month 2026-01` is the same command. Lines are ordered by date, then by id. The JSON file keeps insertion order.

```sh
node src/cli.ts --file ./year.json report 2026-01
```

```text
Month 2026-01 (3 entries)

ID  Date        Description      Account            Debit   Credit
--  ----------  ---------------  ---------------  -------  -------
1   2026-01-01  Opening balance  Assets:Cash      5000.00
1   2026-01-01  Opening balance  Equity:Opening            5000.00
2   2026-01-15  January rent     Expenses:Rent    1200.00
2   2026-01-15  January rent     Assets:Cash               1200.00
3   2026-01-31  Consulting       Assets:Cash       500.50
3   2026-01-31  Consulting       Income:Services            500.50

Account activity
Account            Debit   Credit
---------------  -------  -------
Assets:Cash      5500.50  1200.00
Equity:Opening            5000.00
Expenses:Rent    1200.00
Income:Services            500.50
---------------  -------  -------
Total            6700.50  6700.50
```

January 1 and January 31 are included. February is not. A month with no entries prints `No entries in 2026-03.` One entry uses the word `entry`; more than one uses `entries`.

Activity totals count every posting. They still match, because each entry balances. A trial balance nets those movements instead, which is why January cash is 4300.50 on `--as-of 2026-01-31` and 5500.50 of debits in the activity table.

## CSV export

`export` prints every posting to stdout. `export --month 2026-01` limits the rows to that month. Redirect it to a file:

```sh
node src/cli.ts --file ./year.json export --month 2026-01 > january.csv
```

```text
id,date,description,account,debit,credit
1,2026-01-01,Opening balance,Assets:Cash,5000.00,0.00
1,2026-01-01,Opening balance,Equity:Opening,0.00,5000.00
2,2026-01-15,January rent,Expenses:Rent,1200.00,0.00
2,2026-01-15,January rent,Assets:Cash,0.00,1200.00
3,2026-01-31,Consulting,Assets:Cash,500.50,0.00
3,2026-01-31,Consulting,Income:Services,0.00,500.50
```

Amounts always have two decimal places, and the side that is zero is `0.00`. Fields that contain a comma, a quote, or a line break are quoted, and a quote inside a field is doubled. Rows use LF separators and follow date, then id. A ledger with no postings prints the header only. The process adds a final newline after the last row.

## JSON export

`export-json` prints the ledger document. `--since` and `--until` keep an inclusive date range. Entries outside that range are omitted. Budgets and closed months are kept when their month overlaps the range. Recurring templates are included only in a full export, because a template has no start date. The command does not create or rewrite the ledger.

```sh
node src/cli.ts --file ./year.json export-json --since 2026-02-01 --until 2026-02-28
```

A file that starts with `{` is JSON when passed to `import`. Into an empty ledger, that document replaces the file. Into a ledger that already has data, new entries, budgets, templates, and closed months are appended. Stored entry ids are kept. An id, budget, recurring id, or closed month that already exists is refused and the file is left unchanged. CSV import still assigns the next ledger ids.

## Audit

`audit` reads the ledger file and reports every problem it can find. It does not stop at the first one, and it does not rewrite the file. A clean file, including one whose closed months still have income and expense balances of zero, prints `No issues.` and exits 0. Problems exit 1 and are printed on stdout. `--json` prints `{ "issues": [...] }`. A missing file has no issues and is not created.

The checks are:

- An entry whose debits do not equal its credits, or that has fewer than two postings.
- A repeated entry id.
- An account name that breaks the account rules, such as `???`.
- A closed month that no longer matches. For a month stored as `YYYY-MM`, that means an income or expense account in that month no longer nets to zero. Every entry dated in that month is listed. A stored balance snapshot can also name an account that has no activity.

## CSV import

`import <file.csv>` appends entries from that same CSV. The `id` column groups consecutive rows into one journal entry. Those ids are not stored; each imported entry receives the next ledger id, so existing entries stay in place.

```sh
node src/cli.ts --file ./year.json import ./january.csv
# Imported 3 entries.
```

Every data row is checked before the ledger is written. Descriptions and accounts follow the same rules as `add`, including trimming and the removal of spaces around colons. A problem names the CSV file and the line number, and the ledger is left unchanged:

```text
Error: january.csv: line 3: Debits (10.00) must equal credits (9.00).
```

Rows in one entry must share the date and description. One side of each posting is `0.00` and the other is a positive amount with at most two decimal places. The entry needs 2 to 20 postings, and its debits must equal its credits. A quoted comma or quote is read the same way `export` writes it. LF and CRLF line endings are both accepted. A header-only file imports nothing and does not create a missing ledger. A missing CSV file or a directory path fails without changing the ledger. Invalid arguments, such as a missing path, exit 2. A row that fails validation exits 1.

## Reverse an entry

`reverse <id>` posts a new entry that swaps every debit and credit of that id. The original entry stays in the file. The new description is `Reverse #<id>: <original>`, and the new date is the original date. `--date` and `--desc` (alias `--description`) choose a different date or description.

```sh
node src/cli.ts --file ./book.json reverse 1 --date 2026-01-16 --desc "Void January rent"
# Reversed #1 as #2: Void January rent (2026-01-16, 1200.00)
```

Postings stay in their original order, with the sides exchanged. Reversing the only open activity leaves `No open balances.` A missing id leaves the file unchanged and does not create a missing ledger. When the default description would be longer than 200 characters, pass `--desc`.

## Account statement

`account <name>` lists every posting to that account in date order, then by id, with a running balance. A debit balance ends in `DR`. A credit balance ends in `CR`. `--from` and `--to` are inclusive. The name is matched after the same trimming as `add`, and it is case-sensitive.

```sh
node src/cli.ts --file ./year.json account Assets:Cash --from 2026-01-01 --to 2026-01-31
```

```text
Assets:Cash (3 postings)

Date        ID  Description        Debit   Credit     Balance
----------  --  ---------------  -------  -------  ----------
2026-01-01  1   Opening balance  5000.00           5000.00 DR
2026-01-15  2   January rent              1200.00  3800.00 DR
2026-01-31  3   Consulting        500.50           4300.50 DR
----------  --  ---------------  -------  -------  ----------
Total                            5500.50  1200.00  4300.50 DR
```

January cash received 5000.00 and 500.50 and paid 1200.00, so the ending debit balance is 4300.50. An account with no selected postings prints `No postings for Assets:Cash.` A range with no rows names the dates. `account` does not create or rewrite the ledger.

## Find entries

`find <text>` lists journal lines whose description contains that text. The match is case-sensitive. Separate words are joined, so `find January rent` searches for `January rent`. `--month` keeps one calendar month. `--account` keeps entries that post to that account and prints only that account's lines. Results follow date, then id.

```sh
node src/cli.ts --file ./year.json find rent --account Assets:Cash
```

A ledger with no matches prints `No matching entries.` `find` does not create or rewrite the ledger.

## Recurring entries

`recurring add` stores a journal entry that can be posted once each month. The day is from 1 to 31. In a shorter month, the posting uses the last real day, so day 31 in February 2026 is dated 2026-02-28 and day 31 in February 2024 is dated 2024-02-29.

```sh
node src/cli.ts --file ./year.json recurring add 1 "Monthly rent" Expenses:Rent Assets:Cash 1200
# Added recurring #1: Monthly rent (day 1, 1200.00)
node src/cli.ts --file ./year.json recurring list
node src/cli.ts --file ./year.json recurring apply 2026-01
# Applied #1 from recurring #1: Monthly rent (2026-01-01, 1200.00)
node src/cli.ts --file ./year.json recurring remove 1
```

The flag form matches `add`: `--day`, `--desc`, and one or more `--debit` and `--credit` pairs. `recurring` with no subcommand lists the stored entries and does not create a missing file.

`apply` posts each stored entry for that month in stored order. A later apply for the same month skips entries that already have that recurring id and leaves the file unchanged. Removing a template does not delete entries already posted, and the recurring id is not reused. Posted entries include `recurringId`. Posted entries follow the same budget alerts as `add`.

## Monthly budgets

`budget set` stores a spending limit for one account in one month. Spending is that month's debits minus credits for the account, and it never goes below zero. A credit in the same month, such as a refund, lowers the amount spent. The limit is kept in integer cents in the same JSON file.

```sh
node src/cli.ts --file ./year.json budget set Expenses:Meals 2026-02 50
# Set Expenses:Meals for 2026-02 to 50.00.
node src/cli.ts --file ./year.json budget list --month 2026-02
node src/cli.ts --file ./year.json budget alerts
node src/cli.ts --file ./year.json budget remove Expenses:Meals 2026-02
```

`budget` with no subcommand lists every limit. `list` and `alerts` accept `--month YYYY-MM`. They do not create a missing file.

Status is `under`, `near`, `at`, or `over`. `near` means spending has reached 80 percent of the limit and is still below it. `at` means spending equals the limit. `over` means spending is above it, and the remaining column is `0.00`. `alerts` prints the near, at, and over rows:

```text
Alert: Expenses:Meals is near budget for 2026-01 (spent 80.00, limit 100.00).
```

`add` keeps the same success line. When an account touched by the new entry is near, at, or over its limit for that entry's month, an `Alert:` line follows. Accounts the entry does not touch stay quiet.

## Close a period

`close-period <YYYY-MM>` posts one entry on the last day of that month. It zeroes each `Income` and `Expenses` account for activity dated in that month, and moves the net to `Equity:Retained`. `--equity <account>` chooses a different equity account. Names must be exactly `Income` or `Expenses`, or start with `Income:` or `Expenses:`. Other accounts are left in place. A month with no income or expense activity is still marked closed and does not create an entry.

```sh
node src/cli.ts --file ./year.json close-period 2026-01
# Closed 2026-01 (#5): net loss 699.50 to Equity:Retained.
```

The month is then listed in `closedPeriods`. `add`, `import`, `reverse`, and `recurring apply` refuse any entry dated in a closed month and leave the file unchanged. `reverse --date` uses the new date, so a reversal can land in an open month. Closing a month that is already closed, or closing an earlier month after a later one is closed, is also refused. February uses the 28th, or the 29th in a leap year.

## Storage

Resolution order:

1. `--file <path>` or `--file=<path>` (the last one wins)
2. `$R12_LEDGER_FILE`
3. `~/.r12-ledger.json`

`account`, `audit`, `balance`, `trial-balance`, `stats`, `reconcile`, `find`, `report`, `export`, `export-json`, and `help` do not create a missing file. `add` creates parent directories and replaces the file by writing a temporary file beside it, then renaming that file into place. `import` uses that same write when it appends at least one entry. A header-only CSV does not create a missing ledger. `reverse` uses that same write for the new entry. `recurring add`, `recurring remove`, and a `recurring apply` that posts at least one entry use that same write. `recurring` and `recurring list` do not create a missing file, and neither does `apply` when nothing is stored. `budget list` and `budget alerts` do not create a missing file. `budget set` and `budget remove` use the same write as `add`. `close-period` uses that same write, including when the month has no income or expense activity to move.

Amounts in the JSON file are integer cents, so `0.10 + 0.20` stays `0.30`. One of `debit` or `credit` is `0`, and the other is a positive integer. The first command in this document, rent of 1200.00, is stored as:

```json
{
  "nextId": 2,
  "entries": [
    {
      "id": 1,
      "date": "2026-01-15",
      "description": "January rent",
      "postings": [
        {
          "account": "Expenses:Rent",
          "debit": 120000,
          "credit": 0
        },
        {
          "account": "Assets:Cash",
          "debit": 0,
          "credit": 120000
        }
      ]
    }
  ]
}
```

Ids start at 1 and increase. The file is pretty-printed with a trailing newline. On the next successful `add`, the CLI rewrites this schema; unknown fields are dropped. A missing or too-small `nextId` is raised to one past the highest id. A larger `nextId` is kept, so an id is not reused.

A recurring template is stored separately from the journal. Posted copies include `recurringId`. `nextRecurringId` stays behind after the last template is removed so that id is not reused.

A monthly limit is stored only while one is set. `limit` is integer cents. Removing the last budget drops the `budgets` array. An empty array is read as no budgets.

Closed months are stored in `closedPeriods` as `YYYY-MM` strings. An empty array is read as no closed months.

## Validation and exit codes

Invalid arguments are reported before the ledger is read. A bad flag on a corrupt file exits 2 and leaves the bytes unchanged.

- Exit 0: success. Errors leave stdout empty.
- Exit 2: invalid arguments, including an unbalanced entry, an unknown command, or a bad date, month, or amount.
- Exit 1: the path is a directory, the JSON cannot be parsed, the stored ledger breaks the rules below, or a total no longer fits in a safe integer.

Dates are `YYYY-MM-DD` calendar dates. `2026-02-29` and `2026-04-31` are rejected. `2024-02-29` is accepted. Years `0000` through `0099` are those calendar years. Months are `YYYY-MM`.

Amounts are positive, with no sign, thousands separator, exponent, or leading zero. `0`, `0.00`, `01`, and `1.001` are rejected. `0.50` and `10.5` are accepted. A single amount, and any total the command has to form, must fit in a safe integer number of cents. The largest single amount is `90071992547409.91`.

Descriptions and accounts are required. Leading and trailing whitespace is removed. A control character inside the text, such as a tab or newline, is rejected. Descriptions are at most 200 characters and accounts are at most 80. A description must contain a letter or digit, so `---` is rejected. Each account segment must contain a letter or digit, and a segment cannot have its own surrounding whitespace in the stored file. Pieces separated by colons cannot be empty, so `Assets::Cash` and `:Cash` are rejected. An entry can have from 2 to 20 postings. Stored text must already be in that form: a hand-edited value with surrounding whitespace, an empty segment, punctuation only, or too many postings is rejected and the file is left unchanged.

`--file` and `$R12_LEDGER_FILE` cannot contain control characters. Surrounding whitespace on those paths is removed. A blank `$R12_LEDGER_FILE` selects `~/.r12-ledger.json`.

`help`, `-h`, `--help`, or no command prints usage. `help` takes no arguments. A `--` stops `--file` parsing, so the remaining words are the command and its arguments. That is how a positional description can be `--weird`.

## Tests

```sh
cd tools/r12-ledger
npm test
```

`npm test` runs `node --test tests/*.test.ts`.

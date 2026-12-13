# r9-ledger

A dependency-free TypeScript CLI for a double-entry ledger stored in a JSON file. Every journal entry has two or more postings, and its debits equal its credits. Requires Node.js 22.18 or newer. Node runs the TypeScript directly, with no install or build step.

From the repository root:

```sh
cd tools/r9-ledger
node src/cli.ts help
```

The examples below assume you are in `tools/r9-ledger` and `book.json` is a new file, so entry ids start at 1.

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

A split entry uses flags. `--desc` (alias `--description`) collects words until the next flag. `--debit` and `--credit` each take an account and an amount, and the entry needs at least two postings whose debits equal its credits. An entry can have at most 20 postings.

```sh
node src/cli.ts --file ./payroll.json add \
  --date 2026-03-02 --desc Payroll \
  --debit Expenses:Wages 3000 \
  --debit Expenses:Taxes 450.25 \
  --credit Liabilities:Payable 200 \
  --credit Assets:Cash 3250.25
# Added #1: Payroll (2026-03-02, 3450.25)
```

Postings are stored in the order you give them. `--date=2026-03-02` and `--desc=Payroll` are accepted when the value is a single argument. `--debit` and `--credit` do not take an `=` value.

Account names are case-sensitive. `Assets:Cash` and `assets:cash` are different accounts. A name must contain a letter or digit. Pieces separated by colons cannot be empty. An account is created by posting to it.

Spending before an opening entry leaves cash with a credit balance. Record the opening debit first so later payments leave cash in the Debit column.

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

An empty ledger prints `No entries.` If nothing falls on or before the date, `--as-of 2026-01-31` prints `No entries on or before 2026-01-31.`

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

January 1 and January 31 are included. February is not. A month with no entries prints `No entries in 2026-03.` One entry uses the word `entry`; more than one uses `entries`. Activity totals count every posting in the month. They match, because each entry balances.

## Monthly budgets

`budget set` stores a spending limit for one account in one month. Spending is that month's debits minus credits for the account, and it never goes below zero. A credit in the same month, such as a refund, lowers the amount spent. The limit is kept in the same JSON file, in integer cents.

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

## Recurring entries

`recurring add` stores a template. It does not post a journal entry yet. A monthly template repeats on the start date's day, using the last real day in a shorter month. A weekly template repeats every 7 days from the start date.

```sh
node src/cli.ts --file ./year.json recurring add monthly 2026-01-31 "Rent" Expenses:Rent Assets:Cash 1200
# Added recurring #1: Rent (monthly from 2026-01-31, 1200.00)
node src/cli.ts --file ./year.json recurring apply 2026-03-15
```

`apply` posts every occurrence from each template's start through that date, in date order. An occurrence that already has the same recurring id and date is skipped, so running `apply` again does not duplicate it and does not rewrite the file. A later date posts only the new occurrences. Removing a template leaves entries already posted, and the recurring id is not reused. Posted entries follow the same budget alerts as `add`.

`recurring` with no subcommand lists the templates and does not create a missing file. The flag form is `--every monthly|weekly --start <YYYY-MM-DD> --desc <text>` with `--debit` and `--credit` pairs.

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

Amounts always have two decimal places, and the side that is zero is `0.00`. Fields that contain a comma, a quote, or a line break are quoted, and a quote inside a field is doubled. Rows use LF separators and follow date, then id. A ledger with no postings prints the header only. `export` does not create a missing file.

## CSV import

`import <file.csv>` reads that same CSV back into the ledger. The `id` column groups consecutive rows into one journal entry and those ids are kept, so exporting an imported file produces the same CSV. Existing ids are not overwritten.

```sh
node src/cli.ts --file ./copy.json import ./january.csv
# Imported 3 entries.
```

Every row is checked before the ledger is written. An entry whose debits do not equal its credits is rejected with the file and the line of its last row, and the ledger is left unchanged:

```text
Error: january.csv: line 3: Debits (10.00) must equal credits (9.00).
```

A header-only file imports nothing and does not create a missing ledger. A missing path exits 2. A row that fails validation exits 1. `recurringId` is not part of the CSV.

## Reconcile

`reconcile <account> <statement.csv>` compares that account with a bank statement. The statement is a CSV with the header `date,description,amount`. A positive amount is a debit to the account (money in). A negative amount is a credit (money out). A ledger posting matches a statement row when the date and the signed amount are the same. The description does not have to match. Each line matches at most once, so two identical amounts on the same day stay distinct.

```sh
node src/cli.ts --file ./year.json reconcile Assets:Cash ./bank.csv --from 2026-01-01 --to 2026-01-31
```

Lines inside the optional date window that do not match are printed under `Unmatched ledger` and `Unmatched statement`. A clean window prints `Reconciled N lines. No unmatched entries.` The command only reads the ledger. A bad statement row names the file and line number and does not change the ledger.

## Close a period

`close-period <YYYY-MM>` locks that month and records the trial balance as of its last day. Later balances start from those carried amounts and then add only newer entries. The journal entries stay in the file, so `report` and `export` still show them.

```sh
node src/cli.ts --file ./year.json close-period 2026-01
```

```text
Closed 2026-01. Carried 4 accounts forward to 2026-02-01.
Account            Debit   Credit
---------------  -------  -------
Assets:Cash      4300.50
Equity:Opening            5000.00
Expenses:Rent    1200.00
Income:Services            500.50
```

February's coffee is still included in `balance`, on top of the January amounts. A month with nothing to carry prints `Closed 2026-06. No balances to carry forward.`

`add`, `import`, and `recurring apply` refuse a new entry in a closed month and leave the file unchanged:

```text
Error: Period 2026-01 is closed.
```

Import also refuses to replace an entry that already sits in a closed month:

```text
Error: Entry #1 is in closed period 2026-01 and cannot be edited.
```

Close earlier months before later ones. Closing a month that is already closed, or closing an earlier month after a later one is closed, is refused. February 29 is included in a leap year.

## Stats

`stats` totals the postings on each account in a date range. `--from` and `--to` are inclusive, and either one can be omitted. Count is the number of postings. Debit and credit are the gross totals. Average is the mean posting amount, rounded half up to the nearest cent. Largest is the posting with the greatest amount; an equal amount keeps the earliest date, then the lowest id. The command only reads the ledger.

```sh
node src/cli.ts --file ./year.json stats --from 2026-01-01 --to 2026-01-31
```

```text
Account          Count    Debit   Credit  Average  Largest
---------------  -----  -------  -------  -------  -------------------------------------------
Assets:Cash          3  5500.50  1200.00  2233.50  #1 Opening balance (2026-01-01, 5000.00 DR)
Equity:Opening       1     0.00  5000.00  5000.00  #1 Opening balance (2026-01-01, 5000.00 CR)
Expenses:Rent        1  1200.00     0.00  1200.00  #2 January rent (2026-01-15, 1200.00 DR)
Income:Services      1     0.00   500.50   500.50  #3 Consulting (2026-01-31, 500.50 CR)
```

February's coffee is outside that range. A range with no entries prints `No entries from 2026-03-01 to 2026-03-31.` An empty ledger prints `No entries.`

`--json` prints the same figures. Amounts are decimal strings, and `from` and `to` appear only when they were given.

## Currency

An entry can name its currency with `--currency EUR`. The code is three uppercase letters. Omit it when the amount is already in the base currency. The cents stored in the JSON file stay in that entry's currency. `export`, `stats`, and `reconcile` keep those original amounts.

`balance`, `report`, and `close-period` take `--rates <file>` and convert into the base currency. The file is fixed JSON. One unit of the foreign currency equals the rate in base units. A rate has at most six decimal places. Conversion rounds half up to the cent, and any rounding difference is added to the entry's last posting on the short side so the entry still balances.

```json
{
  "base": "USD",
  "rates": {
    "EUR": "1.08"
  }
}
```

```sh
node src/cli.ts --file ./book.json add 2026-01-15 "January rent" Expenses:Rent Assets:Cash 10 --currency EUR
node src/cli.ts --file ./book.json balance --rates ./rates.json
```

With a 50.00 opening entry already in USD, 10.00 EUR at 1.08 is 10.80 USD:

```text
Balance in USD
Account         Debit  Credit
--------------  -----  ------
Assets:Cash     39.20
Equity:Opening          50.00
Expenses:Rent   10.80
--------------  -----  ------
Total           50.00   50.00
```

`report 2026-01 --rates ./rates.json` uses the same conversion and titles the month `Month 2026-01 in USD (2 entries)`. A foreign entry without `--rates` exits 1 and names the entry. `close-period --rates ./rates.json` stores the carried balances in the base currency.

## Tags

`--tag` on `add` stores one or more labels on the entry. Repeat the flag, or separate tags with a comma. Tags are case-sensitive, and each one must contain a letter or digit. An entry can have at most 20 tags.

```sh
node src/cli.ts --file ./book.json add 2026-01-15 "January rent" Expenses:Rent Assets:Cash 40 --tag client,rent
# Added #1: January rent (2026-01-15, 40.00) [client, rent]
node src/cli.ts --file ./book.json add 2026-01-20 "Coffee" Expenses:Meals Assets:Cash 3 --tag rent
node src/cli.ts --file ./book.json tags
```

```text
Tag     Entries
------  -------
client        1
rent          2
```

`balance`, `report`, and `stats` accept `--tag`. An entry is included only when it has every listed tag. Other entries stay out, including balances carried forward from a closed period.

```sh
node src/cli.ts --file ./book.json balance --tag rent
```

```text
Tagged rent
Account         Debit  Credit
--------------  -----  ------
Assets:Cash             43.00
Expenses:Meals   3.00
Expenses:Rent   40.00
--------------  -----  ------
Total           43.00   43.00
```

That balance is the rent-tagged rent and coffee entries, not the untagged opening. `--tag rent --tag client` keeps only entries that have both. A month with no match prints `No entries tagged client in 2026-02.` `stats --tag rent --json` includes `"tags": ["rent"]`. `tags` on an empty ledger prints `No tags.` and does not create a file.

## Audit

`audit` reads the ledger file and does not change it. A file produced by this CLI prints `No issues.` and exits 0. `--json` prints `{ "issues": [] }`.

It reports four kinds of problems, and exits 1 when it finds any. Issues are printed on stdout.

- An entry is **unbalanced** when its debit and credit totals differ.
- A repeated entry id is a **duplicate id**. The first copy is kept for the other checks.
- An entry **date in a closed period** is reported when that period's carried balances no longer match the entries, or when the entry itself is not a valid balanced entry. A period closed by `close-period` still matches, so its dates are not issues.
- An **unknown account** is a posting account that is not a valid account name, or an account named in a closed snapshot that no entry uses.

```text
Entry #1 posting 1 has unknown account "???".
Entry #1 debits (10.00) must equal credits (9.00).
Duplicate entry id 1.
```

`--json` uses the same messages. Each issue has a `code` of `unbalanced`, `duplicate-id`, `closed-period`, or `unknown-account`. A missing ledger prints no issues and does not create a file.

## Storage

Resolution order:

1. `--file <path>` or `--file=<path>` (the last one wins)
2. `$R9_LEDGER_FILE`
3. `~/.r9-ledger.json`

`balance`, `report`, `export`, `reconcile`, `stats`, `tags`, `audit`, and `help` do not create a missing file. `add` creates parent directories and replaces the file by writing a temporary file beside it, then renaming that file into place.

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

Ids start at 1 and increase. The file is pretty-printed with a trailing newline. A missing or too-small `nextId` is raised to one past the highest id.

A monthly limit is stored only while one is set:

```json
"budgets": [
  {
    "account": "Expenses:Meals",
    "month": "2026-02",
    "limit": 5000
  }
]
```

`limit` is integer cents. Removing the last budget drops the `budgets` array. An empty array is read as no budgets.

A recurring template is stored separately from the journal. Posted copies include `recurringId` and the occurrence date. `nextRecurringId` stays behind after the last template is removed so that id is not reused.

## Validation and exit codes

Invalid arguments are reported before the ledger is read.

- Exit 0: success. Errors leave stdout empty.
- Exit 2: invalid arguments, including an unbalanced entry, an unknown command, or a bad date, month, or amount.
- Exit 1: the path is a directory, the JSON cannot be parsed, the stored ledger breaks the rules below, or a total no longer fits in a safe integer.

Dates are `YYYY-MM-DD` calendar dates. `2026-02-29` and `2026-04-31` are rejected. Months are `YYYY-MM`.

Amounts are positive, with no sign, thousands separator, exponent, or leading zero. `0`, `0.00`, `01`, and `1.001` are rejected. `0.50` and `10.5` are accepted. A single amount, and any total the command has to form, must fit in a safe integer number of cents. The largest single amount is `90071992547409.91`.

Descriptions and accounts are required. Leading and trailing whitespace is removed. A control character inside the text, such as a tab or newline, is rejected. Descriptions are at most 200 characters and accounts are at most 80. A description must contain a letter or digit. Each colon-separated account segment must contain a letter or digit, and empty segments such as `Assets::Cash` are rejected. Spaces around a colon are removed, so `Assets: Cash` is stored as `Assets:Cash`. Stored text must already be in that canonical form.

`--file` and `$R9_LEDGER_FILE` cannot contain control characters. Surrounding whitespace on those paths is removed. A blank `$R9_LEDGER_FILE` selects `~/.r9-ledger.json`.

`help`, `-h`, `--help`, or no command prints usage. `help` takes no arguments. A `--` stops `--file` parsing, so the remaining words are the command and its arguments.

## Tests

```sh
cd tools/r9-ledger
npm test
```

`npm test` runs `node --test tests/*.test.ts`.

# csvstat

A TypeScript command-line tool that reads a UTF-8 CSV file and prints per-column
statistics as a table, or as a JSON array with `--json`. Requires Node.js 22 or
newer and npm.

```sh
cd tools/csvstat
npm ci
npm run build
npm start -- samples/people.csv
```

The compiled command can also be run directly:

```sh
node dist/src/cli.js samples/people.csv
node dist/src/cli.js --json samples/people.csv
node dist/src/cli.js --columns age,score samples/people.csv
node dist/src/cli.js --json --columns score,age samples/people.csv
node dist/src/cli.js --help
```

Options can appear before or after the filename. `--columns` accepts a
comma-separated list of case-sensitive header names, trims whitespace around
each name, and outputs columns in the order requested. It can be repeated;
duplicate names are included only once. Unknown names and empty list entries
are errors. `--columns=age,score` is also supported. Omit the option to include
every column in CSV header order.

The default table uses `-` for missing numeric aggregates. `--json` produces the
original JSON format, with `null` for missing aggregates. For example, the
sample's `age` column produces:

```json
{ "column": "age", "count": 5, "min": 25, "max": 40, "mean": 30, "distinct": 3 }
```

The full expected sample output for `--json` is in `samples/people.stats.json`.

| Field | Meaning |
| --- | --- |
| `column` | Header text, with surrounding whitespace removed. |
| `count` | Number of nonempty cells, including text cells. |
| `min`, `max`, `mean` | Numeric aggregates over finite decimal values; `null` when no numeric cells exist. |
| `distinct` | Number of unique nonempty cell strings; case, whitespace, and spelling are preserved. |

Empty and whitespace-only cells are excluded from all statistics. Numeric
aggregates accept signs, decimals, and scientific notation, ignoring surrounding
whitespace. Text, hexadecimal literals, `NaN`, and infinite values contribute to
`count` and `distinct` but are excluded from numeric aggregates. Numeric results
use JavaScript floating-point arithmetic.

The first record must contain unique, nonempty headers. Quoted commas, escaped
double quotes, embedded newlines, CRLF, and a UTF-8 BOM are supported. Blank lines
are skipped. A header with no data records produces zero counts and `null` numeric
aggregates. Malformed CSV and inconsistent record widths are rejected.

Quotes must enclose the entire field, and embedded quotes must be doubled.
After a closing quote, only a comma, newline, or end of file is accepted;
surrounding spaces are not ignored. NUL bytes are rejected.

CSV syntax diagnostics include the filename, physical line, and logical record
number. Records count the header as record 1 and exclude skipped blank lines;
fields are numbered from 1. Unclosed quotes report the end-of-file location.
Width mismatches report the last physical line of the record and the expected
and actual number of columns. For example:

```text
csvstat: "bad.csv": Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.
```

Output goes to stdout; file and CSV errors go to stderr with exit code 1.
Invalid arguments, including unknown selected columns, produce exit code 2.
The tool reads the file into memory and computes all columns before filtering
the output; distinct counting also stores each unique cell value.

Run the unit and CLI integration tests (including TypeScript compilation):

```sh
npm test
```

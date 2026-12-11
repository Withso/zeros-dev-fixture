# csvq

Query one or two CSV files with a small SQL-like dialect: `SELECT`, `WHERE`,
`JOIN`, `GROUP BY`, `HAVING`, `DISTINCT`, `ORDER BY`, and `LIMIT`.
The file is read into memory, filtered, sorted, and written to stdout as CSV or JSON.
Python 3.10 or newer is required, and the tool uses only the standard library.

From the repository root:

```sh
python3 -m unittest discover -s tools/r9-csvq/tests -v
python3 tools/r9-csvq/csvq.py \
  "SELECT name, age, city FROM 'tools/r9-csvq/tests/fixtures/people.csv' WHERE age >= 40 ORDER BY age DESC"
```

The query is one shell argument, so quote it. A `FROM` path is resolved against the
current working directory. You can also pass the file as an argument and omit `FROM`:

```sh
python3 tools/r9-csvq/csvq.py \
  "SELECT name, age WHERE age >= 72" \
  tools/r9-csvq/tests/fixtures/people.csv
```

`--format` chooses `table`, `csv`, or `json` (`csv` by default). `--json` is the
same as `--format json`. `--delimiter` sets the input separator and the CSV
output separator (`,` by default; `\t` is a tab). `--version` prints `csvq.py`
and the version.

## Examples

People aged 40 or older, oldest first:

```csv
name,age,city
Edsger,72,Eindhoven
Grace,45,New York
Alan,41,Manchester
```

Cities that start with `New`:

```sh
python3 tools/r9-csvq/csvq.py --json \
  "SELECT name FROM 'tools/r9-csvq/tests/fixtures/people.csv' WHERE city LIKE 'New%'"
```

```json
[
  {
    "name": "Grace"
  },
  {
    "name": "Barbara"
  }
]
```

The three highest scores, breaking ties by `id`:

```sh
python3 tools/r9-csvq/csvq.py \
  "SELECT id, score FROM 'tools/r9-csvq/tests/fixtures/scores.csv' ORDER BY score DESC, id ASC LIMIT 3"
```

```csv
id,score
2,10
3,10
10,10
```

How many people live in each city:

```sh
python3 tools/r9-csvq/csvq.py --json \
  "SELECT city, count(*) AS n FROM 'tools/r9-csvq/tests/fixtures/people.csv' GROUP BY city ORDER BY n DESC, city"
```

```json
[
  {
    "city": "New York",
    "n": 2
  },
  {
    "city": "Eindhoven",
    "n": 1
  },
  {
    "city": "London",
    "n": 1
  },
  {
    "city": "Manchester",
    "n": 1
  }
]
```

`count`, `sum`, and `avg` are JSON numbers. A `sum` or `avg` of no values is `null`.

Blank fields are JSON `null`:

```sh
python3 tools/r9-csvq/csvq.py --json \
  "SELECT name, score FROM 'tools/r9-csvq/tests/fixtures/nulls.csv' WHERE score IS NULL OR name IS NULL"
```

```json
[
  {
    "name": "Grace",
    "score": null
  },
  {
    "name": null,
    "score": "5"
  }
]
```

Sample tables live in `tests/fixtures/`. `tests/fixtures/invalid/` holds files that
should fail: an empty file, a duplicate header, a short row, an unclosed quote, and
a blank column name.

## Dialect

```text
SELECT [DISTINCT] columns | aggregates | *
[FROM file [AS name]]
[[LEFT | INNER] JOIN file [AS name] ON key | left.col = right.col]
[WHERE condition]
[GROUP BY columns]
[HAVING condition]
[ORDER BY column_or_aggregate [ASC|DESC], ...]
[LIMIT n [OFFSET n]]
[;]
```

Keywords are case-insensitive. Clause order is fixed: `FROM` and `JOIN`, then
`WHERE`, then `GROUP BY`, then `HAVING`, then `ORDER BY`, then `LIMIT`. One
statement is allowed, and it can join two files. `--` comments are rejected.
`UNION`, `EXCEPT`, `INTERSECT`, `RIGHT JOIN`, `FULL JOIN`, and `CROSS JOIN` are
rejected before the tool opens a file.

`AS` renames a selected column or aggregate: `SELECT name AS person`,
`SELECT name AS "full name"`, or `count(*) AS n`. The alias is the output name.
`ORDER BY` can use it. `WHERE` cannot. An output name wins over a source column
of the same spelling. Quote an alias that contains a space. `FROM file AS name`
sets the name used by `table.column`. Without `AS`, that name is the file name
without `.csv`.

`SELECT` takes `*` or a comma-separated list of columns and aggregates. `*` cannot
be combined with other columns or with `GROUP BY`. Output names must be unique
ignoring case. The aggregates are `count(*)`, `count(column)`,
`count(DISTINCT column)`, `sum(column)`, `sum(DISTINCT column)`, `avg(column)`,
`avg(DISTINCT column)`, `min(column)`, and `max(column)`. `COUNT(DISTINCT *)` is
not supported. `min` and `max` skip blanks. They compare numerically when every
non-blank value is a plain number, and as text otherwise, and they return the
original cell text.
Without `AS`, an aggregate is labeled in lowercase, such as `count(*)` or
`count(distinct city)`. `count` without parentheses is a column name, not an
aggregate.

`DISTINCT` keeps the first output row for each set of values, after `HAVING` and
before `LIMIT`. With `DISTINCT`, every `ORDER BY` column must be selected. A
column named `distinct` can still be selected when it is not the `DISTINCT`
keyword.

### Expressions

`SELECT`, `WHERE`, `HAVING`, and `ORDER BY` accept calculations. `*` and `/`
bind tighter than `+` and `-`, and those bind tighter than `||`. Parentheses
group a calculation. `||` concatenates text. A blank operand makes the result
blank. Arithmetic uses decimal numbers and rejects a non-numeric value or
division by zero. A whole number is printed without a decimal point. Column text
is concatenated as stored, so leading zeros stay. The default output name is the
calculation, such as `age + 1` or `name || '!'`.

`LIMIT` and `OFFSET` are non-negative integers. `LIMIT 0` returns the header and
no rows. `OFFSET` is only valid after `LIMIT`. Rows stay in file order until
`ORDER BY`. `ORDER BY` names a selected alias, a source column, or an aggregate.
An output name wins over a source column of the same spelling. `ORDER BY 1` is
not accepted. `WHERE` sees source columns only, not select aliases or aggregates.

### GROUP BY

A selected column that is not aggregated must appear in `GROUP BY`. With no
`GROUP BY`, aggregates cover the whole filtered input and still produce one row
when that input is empty: `count` is `0`, and `sum` and `avg` are null. `GROUP BY`
on an empty input produces no rows. Groups keep the order of their first row
until `ORDER BY`. Blank cells form one group. Group keys are the original text,
so `01` and `1` stay apart. `count(*)` counts every row in the group.
`count(column)` counts non-blank values. `sum` and `avg` skip blanks and reject
a non-blank value that is not a plain number. `sum` and `avg` use decimal
arithmetic. A whole number is printed without a decimal point.

`ORDER BY` may name a selected alias, a `GROUP BY` column, or an aggregate.
An output name wins over a group key of the same spelling. A grouped query can
order by an aggregate that is not selected, unless `DISTINCT` requires it to be
selected.

`HAVING` is applied after grouping. It can see group columns, aggregates, and
select aliases. `WHERE` cannot. An aggregate used only in `HAVING` does not
become an output column.

### JOIN

`JOIN` and `INNER JOIN` keep only pairs whose keys match. `LEFT JOIN` keeps every
left row and leaves the right columns blank when nothing matches. Only one join
is supported, so a query reads two CSV files. The table name is the optional `AS`
alias, otherwise the file name without `.csv`. Give both tables an alias when
they would otherwise have the same name.

`ON city` joins the column of that name from each file. `ON people.city =
roles.city` names the columns explicitly; an unqualified name must be unique
across both files. Blank keys never match, including blank with blank. Two
numeric keys use the same equality as `=`, so `01` matches `1`. Other keys match
the original text, including case. The result follows the left file, and each
left row is paired with matching right rows in their file order.

`table.column` selects or filters one side when both files have the same header.
`SELECT *` fails if any output name would be repeated. Both files use the same
delimiter. When files are passed on the command line, each `FROM` or `JOIN` name
must match one of them.

### Names and literals

Unquoted names are letters, digits, and underscores (Unicode letters included).
They match headers and the table name without regard to case. Double quotes are
for exact names, spaces, and punctuation; a doubled quote escapes a quote
(`"say ""hi"""`).

Single quotes are strings, with `''` as an escaped quote. Numbers are optional
signs glued to digits, with an optional decimal part: `10`, `-2`, `3.50`, `+4`.
`1e2` is text, not a number. Unquoted `NULL` is the null literal in expressions
and `IN` lists. Quote a column that is actually named `null`. Quote a column
named `not` in an expression, because `NOT` starts a negation.

Unquoted `FROM` names are identifiers joined by dots (`people`, `people.csv`,
`2024.csv`). Anything with a space, hyphen, or directory separator must be a
single-quoted path (a double-quoted name is also accepted). When no files are
passed on the command line, a name without a suffix also tries `.csv` in the
working directory. When files are passed, `FROM` must name one of them (by path,
file name, or stem) instead of reading a different file. Repeated identical paths
count once. Matching more than one file is an error.

### WHERE

Comparisons are `=`, `!=`, `<>`, `<`, `<=`, `>`, and `>=`. `AND` binds tighter
than `OR`. `NOT` binds tighter than `AND` and looser than comparisons, so
`NOT city = 'London' AND age > 40` means `(NOT city = 'London') AND age > 40`.
Parentheses group boolean expressions. Parentheses may also wrap a value on one
side of a comparison, as in `age > (1)`.

`IS NULL`, `IS NOT NULL`, `LIKE`, `NOT LIKE`, `IN`, and `NOT IN` are supported.
`LIKE` is case-sensitive. `%` is any sequence of characters, including newlines,
and `_` is one character. There is no `ESCAPE` clause. An `IN` list is one or
more literals, not a subquery. `LIKE` compares text, so a numeric literal on the
left is an error.

A blank field is NULL. Comparing NULL with anything, including `''` and `NULL`,
is unknown, and `WHERE` keeps only rows whose condition is true. `score != 10`
does not match a blank score; use `IS NULL` / `IS NOT NULL` for blanks. `NOT IN`
a list that contains `NULL` matches nothing unless a value is rejected for
another reason: if no listed value matches and a NULL is present, the result is
unknown.

Numeric rules:

- A numeric literal forces a numeric comparison. The other side must be a plain
  integer or decimal; otherwise the comparison is unknown and the row is removed.
  `code = 1` matches the text `01` and `1`. The output still shows `01`.
- A quoted literal uses the characters as written. `code = '1'` does not match
  `01`, and `score > '9'` is a text comparison (`'10' > '9'` is false).
- Two columns compare as numbers when both values are plain decimals, and as
  text otherwise. `01` equals `1`, and `a` equals `a`.

### ORDER BY

Sorting is stable, and several keys are allowed. The last key is the tie break.
`ASC` is the default. Within the rows being sorted, a column sorts numerically
when every non-blank value is a plain integer or decimal (a leading sign is
allowed). Otherwise it sorts as case-sensitive Unicode code points, not as
locale text.
Blanks sort after every value for `ASC` and before every value for `DESC`.
Equal numeric values, including `01` and `1`, keep their previous order.

Filtering can change that choice. In `mixed.csv` the values `10`, `2`, `a`, `1`
sort as text (`1`, `10`, `2`, `a`). After `WHERE value != 'a'` the remaining
values are all numeric, so they sort as `1`, `2`, `10`.

## CSV input

The first non-empty record is the header. Header cells are stripped; data cells
are not. Names must be non-empty and unique ignoring case. Pass `--header-less`
when the file has no header: every row is data, and the columns are named `c1`,
`c2`, and so on. Rename them in the query with `AS`. The flag applies to every
input file in the query. Every record must have the same number of fields.
Blank lines are skipped. Encoding is UTF-8, and a leading BOM is ignored.
Quoted fields follow normal CSV rules, including embedded commas, quotes, and
newlines. The whole file is loaded into memory.

`--delimiter` is one character and is used for both reading and writing. `"` and
newlines are not delimiters. A whitespace-only cell is text, not NULL.

## Output

CSV is the default: a header row, original cell text, and `\n` line endings.
Blank fields are empty, not the word `NULL`. Aggregates are text in CSV as well.
JSON is an array of objects in output-column order. Blank fields and null
aggregates are `null`. Ordinary columns stay strings, so leading zeros are
preserved. `count`, `sum`, and `avg`, and numeric calculations, are JSON
numbers. `min` and `max` stay strings. Both CSV and JSON end with a newline.
An empty match still prints the CSV header and is a JSON array `[]`.

`--format table` prints a padded text table with a dashed line under the header.
Newlines, tabs, and backslashes in cells are escaped so each record stays on
one line. An empty match prints the header and the dashed line.

## Exit status

| Exit status | Meaning |
| --- | --- |
| `0` | The query ran. It may have returned no rows. |
| `2` | Invalid arguments, SQL, paths, or CSV. The message is on stderr and stdout is empty. |

Errors are prefixed with `csvq.py: error:`. A syntax problem is reported before
the tool tries to open a file named by that query. A bad delimiter is reported
before the query is parsed.

## Library

`csvq.execute(query, files=(), delimiter=",", cwd=None, header=True)` returns a `QueryResult`
of column names, rows of original strings, and a `numeric` flag for each
aggregate column. `render_csv`, `render_json`, and `render_table` format that
result. `QueryError` is the expected failure.

## Limitations

No `UNION`, `RIGHT JOIN`, `FULL JOIN`, `CROSS JOIN`, subqueries, or
data-changing statements. A query can join two files, not more. The only
functions are `count`, `sum`, and `avg`. `LIKE` cannot match a literal `%` or
`_`. File paths are case-sensitive. This is a filter over CSV files, not a
database.

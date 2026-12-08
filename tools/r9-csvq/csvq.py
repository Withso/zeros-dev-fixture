#!/usr/bin/env python3
"""Query one CSV file with SELECT, WHERE, GROUP BY, ORDER BY, and LIMIT.

Blank fields are NULL. Comparisons with NULL are unknown and do not match.
ORDER BY is numeric when every non-blank value in the sorted rows is a
plain integer or decimal. GROUP BY supports count, sum, and avg.
See tools/r9-csvq/README.md for the dialect.
"""

import argparse
import csv
import io
import json
import re
import sys
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path


__version__ = "0.1.0"
__all__ = [
    "QueryError",
    "QueryResult",
    "execute",
    "main",
    "render_csv",
    "render_json",
]

_NUMBER = re.compile(r"[+-]?\d+(?:\.\d+)?\Z")
_CLAUSE_WORDS = {
    "as",
    "from",
    "where",
    "group",
    "having",
    "order",
    "limit",
    "join",
    "inner",
    "left",
    "right",
    "full",
    "cross",
    "union",
    "except",
    "intersect",
}
_AGGREGATES = {"count", "sum", "avg"}
_UNSUPPORTED = {
    "having": "HAVING is not supported",
    "join": "JOIN is not supported",
    "inner": "JOIN is not supported",
    "left": "JOIN is not supported",
    "right": "JOIN is not supported",
    "full": "JOIN is not supported",
    "cross": "JOIN is not supported",
    "union": "UNION is not supported",
    "except": "EXCEPT is not supported",
    "intersect": "INTERSECT is not supported",
}
_EPILOG = """
examples:
  csvq.py "SELECT name, age FROM people.csv WHERE age >= 40 ORDER BY age DESC LIMIT 10"
  csvq.py --json "SELECT city, count(*) AS n FROM people.csv GROUP BY city ORDER BY n DESC"
  csvq.py "SELECT name WHERE age >= 72" people.csv

Blank fields are NULL. Comparisons with NULL are unknown and do not match.
ORDER BY is numeric when every non-blank sorted value is a plain number.
GROUP BY supports count, sum, and avg. Aggregate columns are JSON numbers.
Exit status is 0 when the query runs and 2 when the query or arguments are invalid.
See tools/r9-csvq/README.md for the dialect and CSV rules.
""".strip()


class QueryError(Exception):
    """A query, CSV, or argument error the user can correct."""


@dataclass(frozen=True)
class QueryResult:
    """Projected rows. Blank CSV fields and null aggregates are empty strings.

    ``numeric`` marks aggregate columns. JSON writes those as numbers and writes
    every other value as text. An empty ``numeric`` tuple means every column is text.
    """

    columns: tuple[str, ...]
    rows: tuple[tuple[str, ...], ...]
    numeric: tuple[bool, ...] = ()


@dataclass(frozen=True)
class Token:
    kind: str
    value: str
    start: int
    raw: str


@dataclass(frozen=True)
class ColumnRef:
    name: str
    quoted: bool
    qualifier: str | None = None
    qualifier_quoted: bool = False


@dataclass(frozen=True)
class Literal:
    value: object
    kind: str


@dataclass(frozen=True)
class Field:
    name: str


@dataclass(frozen=True)
class Aggregate:
    function: str
    star: bool
    argument: ColumnRef | None


@dataclass(frozen=True)
class Bound:
    table: str
    header: str


@dataclass(frozen=True)
class Compare:
    op: str
    left: object
    right: object


@dataclass(frozen=True)
class IsNull:
    value: object
    negated: bool


@dataclass(frozen=True)
class Like:
    value: object
    pattern: str
    negated: bool


@dataclass(frozen=True)
class InList:
    value: object
    options: tuple
    negated: bool


@dataclass(frozen=True)
class NotExpr:
    expr: object


@dataclass(frozen=True)
class Logical:
    op: str
    left: object
    right: object


@dataclass(frozen=True)
class SelectItem:
    column: ColumnRef | None = None
    alias: ColumnRef | None = None
    aggregate: Aggregate | None = None


@dataclass(frozen=True)
class OrderItem:
    column: ColumnRef | None = None
    descending: bool = False
    aggregate: Aggregate | None = None


@dataclass(frozen=True)
class Query:
    star: bool
    columns: tuple
    source: str | None
    source_alias: str | None
    where: object
    group: tuple
    order: tuple
    limit: int | None
    offset: int


def normalize_delimiter(value):
    """Accept one character, or the two-character escape \\t for tab."""
    if not isinstance(value, str) or value == "":
        raise QueryError("delimiter must be a single character (use \\t for a tab)")
    if value == "\\t":
        value = "\t"
    if len(value) != 1:
        raise QueryError(
            f"delimiter must be a single character (use \\t for a tab), not {value!r}"
        )
    if value in '\r\n"':
        raise QueryError("delimiter cannot be a quote or a newline")
    return value


def parse_number(text):
    """Return a Decimal when text is a plain decimal, else None.

    Exponents (``1e2``), trailing dots (``5.``), and surrounding spaces are text.
    A leading sign must be adjacent to the first digit.
    """
    if not isinstance(text, str) or _NUMBER.fullmatch(text) is None:
        return None
    return Decimal(text)


def _shown(raw):
    text = raw.replace("\r", "\\r").replace("\n", "\\n")
    if len(text) > 60:
        return text[:57] + "..."
    return text


def tokenize(sql):
    tokens = []
    index = 0
    length = len(sql)
    while index < length:
        char = sql[index]
        if char.isspace():
            index += 1
            continue
        if char in ("'", '"'):
            token, index = _scan_quoted(sql, index, char)
            tokens.append(token)
            continue
        if char == "-" and index + 1 < length and sql[index + 1] == "-":
            raise QueryError(f"comments are not supported (position {index + 1})")
        if char in "+-" or char.isdigit():
            if char in "+-" and (index + 1 >= length or not sql[index + 1].isdigit()):
                raise QueryError(f"unexpected character {char!r} at position {index + 1}")
            start = index
            index += 1
            while index < length and sql[index].isdigit():
                index += 1
            if (
                index < length
                and sql[index] == "."
                and index + 1 < length
                and sql[index + 1].isdigit()
            ):
                index += 1
                while index < length and sql[index].isdigit():
                    index += 1
            raw = sql[start:index]
            tokens.append(Token("number", raw, start, raw))
            continue
        if sql.startswith(("<=", ">=", "!=", "<>"), index):
            raw = sql[index:index + 2]
            tokens.append(Token("op", raw, index, raw))
            index += 2
            continue
        if char in "<>=":
            tokens.append(Token("op", char, index, char))
            index += 1
            continue
        if char in "*,();.":
            tokens.append(Token("punct", char, index, char))
            index += 1
            continue
        if char == "_" or char.isalpha():
            start = index
            index += 1
            while index < length and (sql[index] == "_" or sql[index].isalnum()):
                index += 1
            raw = sql[start:index]
            tokens.append(Token("ident", raw, start, raw))
            continue
        raise QueryError(f"unexpected character {char!r} at position {index + 1}")
    return tokens


def _scan_quoted(sql, index, quote):
    start = index
    index += 1
    chars = []
    while index < len(sql):
        if sql[index] == quote:
            if index + 1 < len(sql) and sql[index + 1] == quote:
                chars.append(quote)
                index += 2
                continue
            index += 1
            kind = "string" if quote == "'" else "quoted"
            return Token(kind, "".join(chars), start, sql[start:index]), index
        chars.append(sql[index])
        index += 1
    label = "string" if quote == "'" else "identifier"
    raise QueryError(f"unclosed {label} starting at position {start + 1}")


class Parser:
    def __init__(self, tokens):
        self.tokens = tokens
        self.i = 0

    def parse_query(self):
        self.expect_keyword("SELECT")
        if self._distinct_is_keyword():
            raise QueryError("DISTINCT is not supported")
        star, columns = self.parse_select_list()
        source = None
        source_alias = None
        self._reject_unsupported()
        if self.accept_keyword("FROM"):
            source, source_alias = self.parse_table()
            self._reject_unsupported()
        where = self.parse_or() if self.accept_keyword("WHERE") else None
        self._reject_unsupported()
        group = self.parse_group() if self.accept_keyword("GROUP") else ()
        self._reject_unsupported()
        order = self.parse_order() if self.accept_keyword("ORDER") else ()
        self._reject_unsupported()
        limit, offset = self.parse_limit()
        self._reject_unsupported()
        if self.accept_punct(";"):
            self._reject_unsupported()
        if self.peek() is not None:
            raise self.fail("end of query")
        return Query(
            star, columns, source, source_alias, where, group, order, limit, offset,
        )

    def parse_select_list(self):
        if self.accept_punct("*"):
            if self.accept_punct(","):
                raise QueryError("SELECT * cannot include other columns")
            return True, ()
        items = [self.parse_select_item()]
        while self.accept_punct(","):
            if self._at_punct("*"):
                raise QueryError("SELECT * cannot include other columns")
            items.append(self.parse_select_item())
        return False, tuple(items)

    def parse_select_item(self):
        if self._starts_aggregate():
            aggregate = self.parse_aggregate()
            alias = self.parse_alias() if self.accept_keyword("AS") else None
            return SelectItem(None, alias, aggregate)
        if self._starts_call():
            raise QueryError("functions are not supported")
        column = self.parse_name()
        alias = self.parse_alias() if self.accept_keyword("AS") else None
        return SelectItem(column, alias)

    def parse_aggregate(self):
        name = self.accept_kind("ident")
        function = name.casefold()
        self.expect_punct("(")
        if self.accept_keyword("DISTINCT"):
            raise QueryError("DISTINCT is not supported")
        if function == "count" and self.accept_punct("*"):
            argument = None
            star = True
        elif self._at_punct("*"):
            raise QueryError(f"{function}(*) is not supported")
        else:
            argument = self.parse_name()
            star = False
        self.expect_punct(")")
        return Aggregate(function.upper(), star, argument)

    def parse_alias(self):
        ref = self.parse_name(what="an alias")
        if ref.qualifier is not None:
            raise QueryError("alias must be a single name")
        return ref

    def parse_table(self):
        source = self.parse_source()
        alias = self.parse_alias().name if self.accept_keyword("AS") else None
        return source, alias

    def parse_source(self):
        if (text := self.accept_kind("string")) is not None:
            if text == "":
                raise QueryError("FROM path is empty")
            return text
        if (text := self.accept_kind("quoted")) is not None:
            if text == "":
                raise QueryError("FROM path is empty")
            return text
        part = self.accept_source_part()
        if part is None:
            raise self.fail("a table or file name")
        parts = [part]
        while self.accept_punct("."):
            nxt = self.accept_source_part()
            if nxt is None:
                raise self.fail("a file name")
            parts.append(nxt)
        return ".".join(parts)

    def parse_group(self):
        self.expect_keyword("BY")
        items = [self.parse_group_item()]
        while self.accept_punct(","):
            items.append(self.parse_group_item())
        return tuple(items)

    def parse_group_item(self):
        if self._starts_call():
            raise QueryError("GROUP BY cannot contain aggregates")
        return self.parse_name()

    def parse_order(self):
        self.expect_keyword("BY")
        items = [self.parse_order_item()]
        while self.accept_punct(","):
            items.append(self.parse_order_item())
        return tuple(items)

    def parse_order_item(self):
        aggregate = None
        column = None
        if self._starts_aggregate():
            aggregate = self.parse_aggregate()
        elif self._starts_call():
            raise QueryError("functions are not supported")
        else:
            column = self.parse_name()
        descending = False
        if self.accept_keyword("DESC"):
            descending = True
        else:
            self.accept_keyword("ASC")
        return OrderItem(column, descending, aggregate)

    def parse_limit(self):
        if not self.accept_keyword("LIMIT"):
            return None, 0
        limit = self.expect_uint("LIMIT")
        offset = self.expect_uint("OFFSET") if self.accept_keyword("OFFSET") else 0
        return limit, offset

    def parse_or(self):
        expr = self.parse_and()
        while self.accept_keyword("OR"):
            expr = Logical("OR", expr, self.parse_and())
        return expr

    def parse_and(self):
        expr = self.parse_not()
        while self.accept_keyword("AND"):
            expr = Logical("AND", expr, self.parse_not())
        return expr

    def parse_not(self):
        # NOT binds looser than comparisons, LIKE, IN, and IS NULL, and tighter than AND.
        if self.accept_keyword("NOT"):
            return NotExpr(self.parse_not())
        if self.accept_punct("("):
            expr = self.parse_or()
            self.expect_punct(")")
            return expr
        return self.parse_predicate()

    def parse_predicate(self):
        left = self.parse_value()
        if self.accept_keyword("IS"):
            negated = self.accept_keyword("NOT") is not None
            self.expect_keyword("NULL")
            return IsNull(left, negated)
        if self.accept_keyword("NOT"):
            if self.accept_keyword("LIKE"):
                return Like(left, self.expect_string(), True)
            if self.accept_keyword("IN"):
                return InList(left, self.parse_literals(), True)
            raise self.fail("LIKE or IN")
        if self.accept_keyword("LIKE"):
            return Like(left, self.expect_string(), False)
        if self.accept_keyword("IN"):
            return InList(left, self.parse_literals(), False)
        op = self.accept_op()
        if op is None:
            raise self.fail("a comparison, IS NULL, LIKE, or IN")
        return Compare(op, left, self.parse_value())

    def parse_value(self):
        if self._starts_aggregate():
            raise QueryError("aggregates are not allowed in WHERE")
        if self._starts_call():
            raise QueryError("functions are not supported")
        if self.accept_punct("("):
            value = self.parse_value()
            self.expect_punct(")")
            return value
        if self.accept_keyword("NULL"):
            return Literal(None, "null")
        if (text := self.accept_kind("string")) is not None:
            return Literal(text, "string")
        token = self.peek()
        if token is not None and token.kind == "number":
            self.i += 1
            number = parse_number(token.value)
            if number is None:
                raise QueryError(f"invalid number: {token.value}")
            return Literal(number, "number")
        token = self.peek()
        if token is not None and token.kind in {"quoted", "ident"}:
            return self.parse_name()
        raise self.fail("a value")

    def parse_literals(self):
        self.expect_punct("(")
        values = [self.parse_literal()]
        while self.accept_punct(","):
            values.append(self.parse_literal())
        self.expect_punct(")")
        return tuple(values)

    def parse_literal(self):
        if self.accept_keyword("NULL"):
            return Literal(None, "null")
        if (text := self.accept_kind("string")) is not None:
            return Literal(text, "string")
        token = self.peek()
        if token is not None and token.kind == "number":
            self.i += 1
            number = parse_number(token.value)
            if number is None:
                raise QueryError(f"invalid number: {token.value}")
            return Literal(number, "number")
        raise self.fail("a literal")

    def parse_name(self, what="a column name"):
        name, quoted = self._parse_ident(what)
        if self.accept_punct("."):
            rest, rest_quoted = self._parse_ident(what)
            return ColumnRef(rest, rest_quoted, name, quoted)
        if not quoted and name.casefold() == "null":
            raise QueryError("NULL is reserved; quote a column named null")
        return ColumnRef(name, quoted)

    def _parse_ident(self, what):
        if (text := self.accept_kind("quoted")) is not None:
            if text == "":
                raise QueryError("quoted identifier is empty")
            return text, True
        text = self.accept_kind("ident")
        if text is None:
            raise self.fail(what)
        return text, False

    def _distinct_is_keyword(self):
        """True when DISTINCT introduces the select list, not a column named distinct."""
        token = self.peek()
        if token is None or token.kind != "ident" or token.value.casefold() != "distinct":
            return False
        if self.i + 1 >= len(self.tokens):
            return False
        nxt = self.tokens[self.i + 1]
        if nxt.kind == "punct" and nxt.value in {";", ","}:
            return False
        if nxt.kind == "ident" and nxt.value.casefold() in _CLAUSE_WORDS:
            return False
        return True

    def _reject_unsupported(self):
        token = self.peek()
        if token is None or token.kind != "ident":
            return
        message = _UNSUPPORTED.get(token.value.casefold())
        if message:
            raise QueryError(message)

    def accept_source_part(self):
        if (text := self.accept_kind("ident")) is not None:
            return text
        token = self.peek()
        if token is not None and token.kind == "number":
            self.i += 1
            return token.value
        return None

    def expect_string(self):
        text = self.accept_kind("string")
        if text is None:
            raise self.fail("a string")
        return text

    def expect_uint(self, label):
        token = self.peek()
        if token is None or token.kind != "number":
            raise self.fail(f"a non-negative integer for {label}")
        self.i += 1
        if re.fullmatch(r"\d+", token.value) is None:
            raise QueryError(f"{label} must be a non-negative integer")
        return int(token.value)

    def expect_keyword(self, word):
        if self.accept_keyword(word) is None:
            raise self.fail(word)

    def expect_punct(self, char):
        if self.accept_punct(char) is None:
            raise self.fail(repr(char))

    def accept_keyword(self, *words):
        token = self.peek()
        if token is None or token.kind != "ident":
            return None
        if token.value.casefold() not in {word.casefold() for word in words}:
            return None
        self.i += 1
        return token

    def accept_op(self):
        token = self.peek()
        if token is None or token.kind != "op":
            return None
        self.i += 1
        return token.value

    def accept_punct(self, char):
        token = self.peek()
        if token is None or token.kind != "punct" or token.value != char:
            return None
        self.i += 1
        return token

    def accept_kind(self, kind):
        token = self.peek()
        if token is None or token.kind != kind:
            return None
        self.i += 1
        return token.value

    def _starts_aggregate(self):
        token = self.peek()
        if token is None or token.kind != "ident":
            return False
        if token.value.casefold() not in _AGGREGATES:
            return False
        return self._starts_call()

    def _starts_call(self):
        token = self.peek()
        if token is None or token.kind != "ident":
            return False
        if self.i + 1 >= len(self.tokens):
            return False
        nxt = self.tokens[self.i + 1]
        return nxt.kind == "punct" and nxt.value == "("

    def _at_punct(self, char):
        token = self.peek()
        return token is not None and token.kind == "punct" and token.value == char

    def peek(self):
        if self.i < len(self.tokens):
            return self.tokens[self.i]
        return None

    def fail(self, expected):
        token = self.peek()
        if token is None:
            raise QueryError(f"syntax error at end of query: expected {expected}")
        raise QueryError(
            f"syntax error at position {token.start + 1}: "
            f"expected {expected}, found {_shown(token.raw)}"
        )


def parse_query(sql):
    if not isinstance(sql, str):
        raise QueryError("query must be a string")
    if sql.strip() == "":
        raise QueryError("query is empty")
    return Parser(tokenize(sql)).parse_query()


def execute(query, files=(), delimiter=",", cwd=None):
    """Run ``query`` against one CSV file and return original cell text.

    ``files`` is one path or an iterable of paths. Relative paths and an unquoted
    ``FROM`` name are resolved against ``cwd`` (the process working directory by
    default). Blank fields are NULL while the predicate runs and empty strings
    in the returned rows.
    """
    if files is None:
        files = ()
    elif isinstance(files, (str, Path)):
        files = (files,)
    else:
        files = tuple(files)
    delimiter = normalize_delimiter(delimiter)
    parsed = parse_query(query)
    base = Path.cwd() if cwd is None else Path(cwd)
    path = resolve_source(parsed.source, files, base)
    headers, rows = load_csv(path, delimiter)
    table = _table_name(parsed.source_alias, path)
    columns = tuple(Bound(table, name) for name in headers)
    return evaluate(parsed, columns, rows)


def resolve_source(source, files, cwd):
    provided = _provided_paths(files, cwd)
    if source is None:
        if len(provided) == 1:
            return _ensure_file(provided[0])
        if not provided:
            raise QueryError("provide a CSV file or a FROM clause")
        raise QueryError("FROM is required when more than one CSV file is given")
    if provided:
        matches = [path for path in provided if _source_matches(source, path)]
        if not matches:
            raise QueryError(f"CSV source does not match the given files: {source}")
        if len(matches) > 1:
            raise QueryError(f"ambiguous CSV source: {source}")
        return _ensure_file(matches[0])
    return _ensure_file(_locate(source, cwd))


def _provided_paths(files, cwd):
    paths = []
    seen = set()
    for file in files:
        path = cwd / Path(file)
        key = path.as_posix()
        if key in seen:
            continue
        seen.add(key)
        paths.append(path)
    return paths


def _source_matches(source, path):
    normalized = source.replace("\\", "/")
    basename = Path(normalized).name
    return normalized in {path.name, path.stem, path.as_posix(), str(path)} or basename == path.name


def _locate(source, cwd):
    raw = Path(source)
    candidate = raw if raw.is_absolute() else cwd / raw
    if candidate.is_file():
        return candidate
    if raw.suffix == "":
        with_csv = candidate.with_suffix(".csv")
        if with_csv.is_file() or not candidate.exists():
            return with_csv
    return candidate


def _table_name(alias, path):
    if alias:
        return alias
    return path.stem or path.name


def _ensure_file(path):
    if path.is_dir():
        raise QueryError(f"CSV path is a directory: {path}")
    if not path.is_file():
        raise QueryError(f"CSV file not found: {path}")
    return path


def load_csv(path, delimiter):
    try:
        handle = path.open(newline="", encoding="utf-8-sig")
    except OSError as exc:
        raise QueryError(f"unable to read {path}: {exc}") from exc
    with handle:
        try:
            reader = csv.reader(handle, delimiter=delimiter, strict=True)
            headers = None
            rows = []
            for row in reader:
                # A blank line is an empty record, not a row of empty fields.
                if row == []:
                    continue
                if headers is None:
                    headers = _headers(row, path, reader.line_num)
                    continue
                if len(row) != len(headers):
                    raise QueryError(
                        f"{path}:{reader.line_num}: expected {len(headers)} fields, "
                        f"found {len(row)}"
                    )
                rows.append(dict(zip(headers, row)))
            if headers is None:
                raise QueryError(f"{path} is empty")
            return headers, rows
        except QueryError:
            raise
        except csv.Error as exc:
            raise QueryError(f"unable to parse {path}: {exc}") from exc
        except UnicodeError as exc:
            raise QueryError(f"unable to read {path}: {exc}") from exc


def _headers(row, path, line):
    headers = []
    seen = {}
    for cell in row:
        name = cell.strip()
        if name == "":
            raise QueryError(f"{path}:{line}: empty column name")
        key = name.casefold()
        if key in seen:
            raise QueryError(f"{path}:{line}: duplicate column name: {name}")
        seen[key] = name
        headers.append(name)
    return headers


def evaluate(query, columns, rows):
    columns = tuple(columns)
    where = bind(query.where, columns)
    if query.star and _is_grouped(query):
        raise QueryError("SELECT * cannot be combined with GROUP BY")
    filtered = [row for row in rows if where is None or eval_expr(where, row) is True]
    if _is_grouped(query):
        return _evaluate_grouped(query, columns, filtered)
    outputs = _outputs(query, columns)
    _unique_outputs(outputs)
    specs = [
        (resolve_order_column(item.column, columns, outputs), item.descending)
        for item in query.order
    ]
    filtered = sort_rows(filtered, specs)
    names = tuple(name for name, _source in outputs)
    table = [tuple(row[source] for _name, source in outputs) for row in filtered]
    start = query.offset
    stop = None if query.limit is None else start + query.limit
    return QueryResult(names, tuple(table[start:stop]))


def _is_grouped(query):
    if query.group:
        return True
    if any(item.aggregate is not None for item in query.columns):
        return True
    return any(item.aggregate is not None for item in query.order)


def _evaluate_grouped(query, columns, rows):
    group_headers = []
    seen = set()
    for ref in query.group:
        bound = resolve_bound(ref, columns)
        if bound.header in seen:
            raise QueryError(f"duplicate GROUP BY column: {bound.header}")
        seen.add(bound.header)
        group_headers.append(bound.header)

    outputs = []
    for item in query.columns:
        if item.aggregate is not None:
            spec = _aggregate_spec(item.aggregate, columns)
            name = item.alias.name if item.alias is not None else _aggregate_label(spec)
            outputs.append((name, spec))
            continue
        bound = resolve_bound(item.column, columns)
        if bound.header not in seen:
            raise QueryError(f"column {bound.header} must appear in GROUP BY or an aggregate")
        name = item.alias.name if item.alias is not None else bound.header
        outputs.append((name, ("column", bound.header)))
    _unique_outputs(outputs)

    hidden = []
    order_fields = []
    for item in query.order:
        field, extra = _resolve_grouped_order(item, outputs, group_headers, columns)
        order_fields.append((field, item.descending))
        if extra is not None:
            hidden.append(extra)

    grouped = _group_rows(rows, group_headers, outputs, hidden)
    grouped = sort_rows(grouped, order_fields)
    names = tuple(name for name, _spec in outputs)
    table = [tuple(row[name] for name, _spec in outputs) for row in grouped]
    numeric = tuple(spec[0] == "agg" for _name, spec in outputs)
    start = query.offset
    stop = None if query.limit is None else start + query.limit
    return QueryResult(names, tuple(table[start:stop]), numeric)


def _aggregate_spec(aggregate, columns):
    if aggregate.star:
        return ("agg", aggregate.function, None, "*")
    bound = resolve_bound(aggregate.argument, columns)
    return ("agg", aggregate.function, bound.header, bound.header)


def _aggregate_label(spec):
    function = spec[1].lower()
    if spec[2] is None:
        return f"{function}(*)"
    return f"{function}({spec[3]})"


def _hidden_aggregate_key(spec):
    argument = "*" if spec[2] is None else spec[2]
    return f"\0{spec[1]}:{argument}"


def _resolve_grouped_order(item, outputs, group_headers, columns):
    if item.aggregate is not None:
        spec = _aggregate_spec(item.aggregate, columns)
        for name, out_spec in outputs:
            if out_spec == spec:
                return name, None
        return _hidden_aggregate_key(spec), (_hidden_aggregate_key(spec), spec)
    ref = item.column
    if ref.qualifier is None:
        if ref.quoted:
            for name, _spec in outputs:
                if name == ref.name:
                    return name, None
        else:
            folded = ref.name.casefold()
            for name, _spec in outputs:
                if name.casefold() == folded:
                    return name, None
    bound = resolve_bound(ref, columns)
    if bound.header in group_headers:
        return bound.header, None
    raise QueryError(
        f"column {bound.header} cannot be used in ORDER BY without grouping or aggregating it"
    )


def _group_rows(rows, group_headers, outputs, hidden):
    # No GROUP BY clause means one group over the whole filtered input, including
    # an empty input. GROUP BY on an empty input yields no groups.
    buckets = {}
    order = []
    if not group_headers:
        buckets[()] = list(rows)
        order.append(())
    else:
        for row in rows:
            key = tuple(row[header] for header in group_headers)
            if key not in buckets:
                buckets[key] = []
                order.append(key)
            buckets[key].append(row)
    return [
        _finish_group(key, buckets[key], group_headers, outputs, hidden)
        for key in order
    ]


def _finish_group(key, members, group_headers, outputs, hidden):
    record = {header: value for header, value in zip(group_headers, key)}
    computed = {}
    for _name, spec in outputs:
        if spec not in computed:
            computed[spec] = _compute_spec(spec, members)
    for name, spec in outputs:
        record[name] = computed[spec]
    for name, spec in hidden:
        if spec not in computed:
            computed[spec] = _compute_spec(spec, members)
        record[name] = computed[spec]
    return record


def _compute_spec(spec, members):
    if spec[0] == "column":
        return members[0][spec[1]] if members else ""
    function, key, display = spec[1], spec[2], spec[3]
    if function == "COUNT" and key is None:
        return str(len(members))
    values = []
    for row in members:
        raw = row[key]
        if raw == "":
            continue
        values.append(raw)
    if function == "COUNT":
        return str(len(values))
    numbers = []
    for raw in values:
        if parse_number(raw) is None:
            raise QueryError(f"{function.lower()}({display}): {raw!r} is not a number")
        numbers.append(Decimal(raw))
    if not numbers:
        return ""
    total = sum(numbers, Decimal(0))
    if function == "SUM":
        return _format_decimal(total)
    if function == "AVG":
        return _format_decimal(total / Decimal(len(numbers)))
    raise QueryError(f"internal error: unexpected aggregate {function}")


def _format_decimal(value):
    integral = value.to_integral_value()
    if value == integral:
        return str(integral)
    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def _outputs(query, columns):
    if query.star:
        return [(column.header, column.header) for column in columns]
    outputs = []
    for item in query.columns:
        bound = resolve_bound(item.column, columns)
        output = item.alias.name if item.alias is not None else bound.header
        outputs.append((output, bound.header))
    return outputs


def _unique_outputs(outputs):
    seen = {}
    for name, _source in outputs:
        key = name.casefold()
        if key in seen:
            raise QueryError(f"duplicate output column: {name}")
        seen[key] = name


def _name_match(wanted, quoted, actual):
    if quoted:
        return wanted == actual
    return wanted.casefold() == actual.casefold()


def _column_text(ref):
    if ref.qualifier:
        return f"{ref.qualifier}.{ref.name}"
    return ref.name


def resolve_bound(ref, columns):
    if ref.qualifier is not None:
        pool = [
            column
            for column in columns
            if _name_match(ref.qualifier, ref.qualifier_quoted, column.table)
        ]
        if not pool:
            raise QueryError(f"unknown table: {ref.qualifier}")
    else:
        pool = list(columns)
    matches = [column for column in pool if _name_match(ref.name, ref.quoted, column.header)]
    if not matches:
        raise QueryError(f"unknown column: {_column_text(ref)}")
    if len(matches) > 1:
        raise QueryError(f"ambiguous column: {_column_text(ref)}")
    return matches[0]


def resolve_source_column(ref, columns):
    return resolve_bound(ref, columns).header


def resolve_order_column(ref, columns, outputs):
    """Prefer a SELECT alias, then a source column. WHERE cannot see aliases."""
    if ref.qualifier is None:
        if ref.quoted:
            for output_name, source in outputs:
                if output_name == ref.name:
                    return source
        else:
            folded = ref.name.casefold()
            for output_name, source in outputs:
                if output_name.casefold() == folded:
                    return source
    return resolve_source_column(ref, columns)


def bind(expr, columns):
    if expr is None or isinstance(expr, (Literal, Field)):
        return expr
    if isinstance(expr, ColumnRef):
        return Field(resolve_source_column(expr, columns))
    if isinstance(expr, Compare):
        return Compare(expr.op, bind(expr.left, columns), bind(expr.right, columns))
    if isinstance(expr, IsNull):
        return IsNull(bind(expr.value, columns), expr.negated)
    if isinstance(expr, Like):
        return Like(bind(expr.value, columns), expr.pattern, expr.negated)
    if isinstance(expr, InList):
        options = tuple(bind(option, columns) for option in expr.options)
        return InList(bind(expr.value, columns), options, expr.negated)
    if isinstance(expr, NotExpr):
        return NotExpr(bind(expr.expr, columns))
    if isinstance(expr, Logical):
        return Logical(expr.op, bind(expr.left, columns), bind(expr.right, columns))
    raise QueryError(f"internal error: unexpected expression {type(expr).__name__}")


def eval_expr(expr, row):
    if isinstance(expr, Logical):
        left = eval_expr(expr.left, row)
        if expr.op == "AND":
            if left is False:
                return False
            right = eval_expr(expr.right, row)
            if right is False:
                return False
            if left is True and right is True:
                return True
            return None
        if left is True:
            return True
        right = eval_expr(expr.right, row)
        if right is True:
            return True
        if left is False and right is False:
            return False
        return None
    if isinstance(expr, NotExpr):
        value = eval_expr(expr.expr, row)
        if value is None:
            return None
        return not value
    if isinstance(expr, Compare):
        left, left_kind = eval_value(expr.left, row)
        right, right_kind = eval_value(expr.right, row)
        return compare(expr.op, left, left_kind, right, right_kind)
    if isinstance(expr, IsNull):
        value, _kind = eval_value(expr.value, row)
        return (value is not None) if expr.negated else (value is None)
    if isinstance(expr, Like):
        return eval_like(expr, row)
    if isinstance(expr, InList):
        return eval_in(expr, row)
    raise QueryError(f"internal error: unexpected expression {type(expr).__name__}")


def eval_value(expr, row):
    if isinstance(expr, Field):
        raw = row[expr.name]
        if raw == "":
            return None, "column"
        return raw, "column"
    if isinstance(expr, Literal):
        return expr.value, expr.kind
    raise QueryError(f"internal error: unexpected value {type(expr).__name__}")


def compare(op, left, left_kind, right, right_kind):
    """Compare with SQL unknown-logic for NULL.

    A numeric literal forces a numeric comparison. Two columns compare as numbers
    when both values are plain decimals; otherwise, and for quoted text, the
    original characters are compared.
    """
    if left is None or right is None:
        return None
    if left_kind == "number" or right_kind == "number":
        left_number = left if left_kind == "number" else parse_number(left) if isinstance(left, str) else None
        right_number = right if right_kind == "number" else parse_number(right) if isinstance(right, str) else None
        if left_number is None or right_number is None:
            return None
        return _apply(op, left_number, right_number)
    if left_kind == "column" and right_kind == "column":
        left_number = parse_number(left) if isinstance(left, str) else None
        right_number = parse_number(right) if isinstance(right, str) else None
        if left_number is not None and right_number is not None:
            return _apply(op, left_number, right_number)
    if not isinstance(left, str) or not isinstance(right, str):
        return None
    return _apply(op, left, right)


def _apply(op, left, right):
    if op == "=":
        return left == right
    if op in ("!=", "<>"):
        return left != right
    if op == "<":
        return left < right
    if op == "<=":
        return left <= right
    if op == ">":
        return left > right
    if op == ">=":
        return left >= right
    raise QueryError(f"internal error: unexpected operator {op}")


def eval_like(expr, row):
    value, kind = eval_value(expr.value, row)
    if value is None:
        return None
    if kind == "number" or not isinstance(value, str):
        raise QueryError("LIKE requires text")
    matched = _like_regex(expr.pattern).fullmatch(value) is not None
    return (not matched) if expr.negated else matched


def _like_regex(pattern):
    parts = []
    for char in pattern:
        if char == "%":
            parts.append(".*")
        elif char == "_":
            parts.append(".")
        else:
            parts.append(re.escape(char))
    return re.compile("".join(parts), re.DOTALL)


def eval_in(expr, row):
    value, kind = eval_value(expr.value, row)
    if value is None:
        return None
    unknown = False
    for option in expr.options:
        other, other_kind = eval_value(option, row)
        result = compare("=", value, kind, other, other_kind)
        if result is True:
            return not expr.negated
        if result is None:
            unknown = True
    if unknown:
        return None
    return expr.negated


def sort_rows(rows, specs):
    """Sort stably, least-significant key first.

    A column is numeric when every non-blank value is a plain decimal.
    Blanks sort after every value for ASC and before every value for DESC.
    """
    ordered = list(rows)
    for header, descending in reversed(specs):
        numeric = all(
            row[header] == "" or parse_number(row[header]) is not None for row in ordered
        )

        def key(row, header=header, numeric=numeric):
            raw = row[header]
            if raw == "":
                # (1,) sorts after values in ASC and before them when reverse=True.
                return (1,)
            if numeric:
                return (0, parse_number(raw))
            return (0, raw)

        ordered.sort(key=key, reverse=descending)
    return ordered


def render_csv(result, delimiter=","):
    delimiter = normalize_delimiter(delimiter)
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, delimiter=delimiter, lineterminator="\n")
    writer.writerow(result.columns)
    writer.writerows(result.rows)
    return buffer.getvalue()


def render_json(result):
    flags = result.numeric
    if len(flags) != len(result.columns):
        flags = (False,) * len(result.columns)
    payload = []
    for row in result.rows:
        item = {}
        for column, value, is_number in zip(result.columns, row, flags):
            if value == "":
                item[column] = None
            elif is_number:
                number = parse_number(value)
                if number is None:
                    item[column] = value
                elif number == number.to_integral_value():
                    item[column] = int(number)
                else:
                    item[column] = float(number)
            else:
                item[column] = value
        payload.append(item)
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


def build_parser():
    parser = argparse.ArgumentParser(
        prog="csvq.py",
        description="Query CSV files with SELECT, WHERE, GROUP BY, ORDER BY, and LIMIT.",
        epilog=_EPILOG,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument(
        "--json",
        action="store_true",
        help="write a JSON array of objects instead of CSV",
    )
    parser.add_argument(
        "--delimiter",
        default=",",
        help="input and output delimiter (default: comma; \\t is a tab)",
    )
    parser.add_argument("query", help="one SELECT query (quote it in the shell)")
    parser.add_argument(
        "files",
        nargs="*",
        metavar="CSV",
        help="input files; omit when FROM names a file",
    )
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(sys.argv[1:] if argv is None else list(argv))
    try:
        result = execute(args.query, args.files, delimiter=args.delimiter)
        sys.stdout.write(render_json(result) if args.json else render_csv(result, args.delimiter))
    except QueryError as exc:
        print(f"{parser.prog}: error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

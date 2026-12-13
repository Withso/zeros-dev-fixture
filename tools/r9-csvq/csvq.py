#!/usr/bin/env python3
"""Query CSV files with SELECT, WHERE, JOIN, GROUP BY, HAVING, and LIMIT.

Blank fields are NULL. Comparisons with NULL are unknown and do not match.
ORDER BY is numeric when every non-blank value in the sorted rows is a
plain integer or decimal. GROUP BY supports count, sum, and avg.
INNER JOIN and LEFT JOIN read two CSV files. See tools/r9-csvq/README.md.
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
    "render_table",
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
_AGGREGATES = {"count", "sum", "avg", "min", "max"}
_NUMERIC_AGGS = {"COUNT", "SUM", "AVG"}
_UNSUPPORTED = {
    "union": "UNION is not supported",
    "except": "EXCEPT is not supported",
    "intersect": "INTERSECT is not supported",
}
_JOIN_WORDS = {"join", "inner", "left", "right", "full", "cross"}
_EPILOG = """
examples:
  csvq.py "SELECT name, age FROM people.csv WHERE age >= 40 ORDER BY age DESC LIMIT 10"
  csvq.py --format json "SELECT city, count(*) AS n FROM people.csv GROUP BY city HAVING n > 1"
  csvq.py --header-less "SELECT c1 AS name, c2 AS age FROM data.csv ORDER BY age DESC, name LIMIT 10"

Blank fields are NULL. Comparisons with NULL are unknown and do not match.
ORDER BY is numeric when every non-blank sorted value is a plain number.
GROUP BY supports count, sum, avg, min, and max. count, sum, and avg are JSON numbers.
SELECT can add, subtract, multiply, divide, and concatenate with ||.
--format chooses table, csv, or json. --json is the same as --format json.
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
class AggRef:
    """A grouped aggregate value stored on the finished group record."""

    key: str
    numeric: bool = True
    spec: tuple = ()


@dataclass(frozen=True)
class BinOp:
    op: str
    left: object
    right: object


@dataclass(frozen=True)
class UnaryOp:
    op: str
    expr: object


@dataclass(frozen=True)
class Paren:
    expr: object


@dataclass(frozen=True)
class Aggregate:
    function: str
    star: bool
    argument: ColumnRef | None
    distinct: bool = False


@dataclass(frozen=True)
class Bound:
    """One input column. ``key`` is the field name used inside row dicts."""

    table: str
    header: str
    key: str = ""

    def __post_init__(self):
        if self.key == "":
            object.__setattr__(self, "key", self.header)


@dataclass(frozen=True)
class Join:
    source: str
    alias: str | None
    left: ColumnRef
    right: ColumnRef
    same_name: bool
    kind: str = "inner"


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
    expr: object = None
    label: str | None = None


@dataclass(frozen=True)
class OrderItem:
    column: ColumnRef | None = None
    descending: bool = False
    aggregate: Aggregate | None = None
    expr: object = None


@dataclass(frozen=True)
class Query:
    star: bool
    distinct: bool
    columns: tuple
    source: str | None
    source_alias: str | None
    join: Join | None
    where: object
    group: tuple
    having: object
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
        if char.isdigit():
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
        if sql.startswith("||", index):
            tokens.append(Token("op", "||", index, "||"))
            index += 2
            continue
        if char in "+-/":
            tokens.append(Token("op", char, index, char))
            index += 1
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
        self.allow_aggregates = False

    def parse_query(self):
        self.expect_keyword("SELECT")
        distinct = self._take_select_distinct()
        star, columns = self.parse_select_list()
        source = None
        source_alias = None
        join = None
        self._reject_unsupported()
        if self.accept_keyword("FROM"):
            source, source_alias = self.parse_table()
            join = self.parse_join_clause()
            if join is not None and self._another_join():
                raise QueryError("only one JOIN is supported")
            self._reject_unsupported()
        where = self.parse_or() if self.accept_keyword("WHERE") else None
        self._reject_unsupported()
        group = self.parse_group() if self.accept_keyword("GROUP") else ()
        self._reject_unsupported()
        having = self.parse_having() if self.accept_keyword("HAVING") else None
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
            star, distinct, columns, source, source_alias, join, where, group, having,
            order, limit, offset,
        )

    def parse_select_list(self):
        self.allow_aggregates = True
        try:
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
        finally:
            self.allow_aggregates = False

    def parse_select_item(self):
        expr, label = self._parse_concat()
        alias = self.parse_alias() if self.accept_keyword("AS") else None
        if isinstance(expr, Literal) and expr.kind == "null":
            raise QueryError("NULL is reserved; quote a column named null")
        if isinstance(expr, ColumnRef):
            return SelectItem(expr, alias)
        if isinstance(expr, Aggregate):
            return SelectItem(None, alias, expr)
        return SelectItem(None, alias, None, expr, label)

    def parse_aggregate(self):
        name = self.accept_kind("ident")
        function = name.casefold()
        self.expect_punct("(")
        distinct = self.accept_keyword("DISTINCT") is not None
        if function == "count" and self.accept_punct("*"):
            if distinct:
                raise QueryError("COUNT(DISTINCT *) is not supported")
            argument = None
            star = True
        elif self._at_punct("*"):
            raise QueryError(f"{function.lower()}(*) is not supported")
        else:
            argument = self.parse_name()
            star = False
        self.expect_punct(")")
        return Aggregate(function.upper(), star, argument, distinct)

    def parse_join_clause(self):
        if self.accept_keyword("LEFT"):
            self.expect_keyword("JOIN")
            kind = "left"
        elif self.accept_keyword("RIGHT", "FULL", "CROSS"):
            raise QueryError("only INNER JOIN and LEFT JOIN are supported")
        elif self.accept_keyword("INNER"):
            self.expect_keyword("JOIN")
            kind = "inner"
        elif self.accept_keyword("JOIN"):
            kind = "inner"
        else:
            return None
        source, alias = self.parse_table()
        self.expect_keyword("ON")
        left = self.parse_name()
        token = self.peek()
        if token is not None and token.kind == "op":
            if token.value != "=":
                raise QueryError("JOIN only supports equality")
            self.i += 1
            right = self.parse_name()
            return Join(source, alias, left, right, False, kind)
        if left.qualifier is not None:
            raise QueryError("qualify both JOIN columns with ON left.col = right.col")
        return Join(source, alias, left, left, True, kind)

    def parse_having(self):
        self.allow_aggregates = True
        try:
            return self.parse_or()
        finally:
            self.allow_aggregates = False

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
        hyphen = self.peek()
        if hyphen is not None and hyphen.kind == "op" and hyphen.value == "-":
            raise QueryError(f"unexpected character '-' at position {hyphen.start + 1}")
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
        self.allow_aggregates = True
        try:
            items = [self.parse_order_item()]
            while self.accept_punct(","):
                items.append(self.parse_order_item())
            return tuple(items)
        finally:
            self.allow_aggregates = False

    def parse_order_item(self):
        expr, _label = self._parse_concat()
        descending = False
        if self.accept_keyword("DESC"):
            descending = True
        else:
            self.accept_keyword("ASC")
        if isinstance(expr, ColumnRef):
            return OrderItem(expr, descending)
        if isinstance(expr, Aggregate):
            return OrderItem(None, descending, expr)
        return OrderItem(None, descending, None, expr)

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
        if self._at_punct("("):
            saved = self.i
            try:
                self.i += 1
                expr, _label = self._parse_concat()
                if self.accept_punct(")") and self._continues_predicate():
                    return self._predicate_after_value(expr)
            except QueryError:
                pass
            self.i = saved
            self.expect_punct("(")
            expr = self.parse_or()
            self.expect_punct(")")
            return expr
        return self.parse_predicate()

    def _continues_predicate(self):
        token = self.peek()
        if token is None:
            return False
        if token.kind == "op" and token.value in {"=", "!=", "<>", "<", "<=", ">", ">="}:
            return True
        if token.kind == "ident" and token.value.casefold() in {"is", "like", "in", "not"}:
            return True
        return False

    def parse_predicate(self):
        expr, _label = self._parse_concat()
        return self._predicate_after_value(expr)

    def _predicate_after_value(self, left):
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
        op = self.accept_op("=", "!=", "<>", "<", "<=", ">", ">=")
        if op is None:
            raise self.fail("a comparison, IS NULL, LIKE, or IN")
        right, _label = self._parse_concat()
        return Compare(op, left, right)

    def _parse_concat(self):
        expr, label = self._parse_add()
        while self.accept_op("||"):
            right, right_label = self._parse_add()
            expr = BinOp("||", expr, right)
            label = f"{label} || {right_label}"
        return expr, label

    def _parse_add(self):
        expr, label = self._parse_mul()
        while True:
            op = self.accept_op("+", "-")
            if op is None:
                break
            right, right_label = self._parse_mul()
            expr = BinOp(op, expr, right)
            label = f"{label} {op} {right_label}"
        return expr, label

    def _parse_mul(self):
        expr, label = self._parse_unary()
        while True:
            if self.accept_punct("*"):
                op = "*"
            else:
                op = self.accept_op("/")
                if op is None:
                    break
            right, right_label = self._parse_unary()
            expr = BinOp(op, expr, right)
            label = f"{label} {op} {right_label}"
        return expr, label

    def _parse_unary(self):
        token = self.peek()
        if token is not None and token.kind == "op" and token.value in "+-":
            self.i += 1
            expr, label = self._parse_unary()
            return UnaryOp(token.value, expr), f"{token.value}{label}"
        return self._parse_primary()

    def _parse_primary(self):
        if self._starts_aggregate():
            if not self.allow_aggregates:
                raise QueryError("aggregates are not allowed in WHERE")
            aggregate = self.parse_aggregate()
            return aggregate, _aggregate_node_label(aggregate)
        if self._starts_call():
            raise QueryError("functions are not supported")
        if self.accept_punct("("):
            expr, label = self._parse_concat()
            self.expect_punct(")")
            return Paren(expr), f"({label})"
        if self.accept_keyword("NULL"):
            return Literal(None, "null"), "NULL"
        if (text := self.accept_kind("string")) is not None:
            return Literal(text, "string"), "'" + text.replace("'", "''") + "'"
        token = self.peek()
        if token is not None and token.kind == "number":
            self.i += 1
            number = parse_number(token.value)
            if number is None:
                raise QueryError(f"invalid number: {token.value}")
            return Literal(number, "number"), token.value
        token = self.peek()
        if token is not None and token.kind in {"quoted", "ident"}:
            ref = self.parse_name()
            return ref, _column_label(ref)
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
        sign = ""
        token = self.peek()
        if token is not None and token.kind == "op" and token.value in "+-":
            nxt = self.tokens[self.i + 1] if self.i + 1 < len(self.tokens) else None
            if nxt is not None and nxt.kind == "number":
                sign = token.value
                self.i += 1
        token = self.peek()
        if token is not None and token.kind == "number":
            self.i += 1
            number = parse_number(sign + token.value)
            if number is None:
                raise QueryError(f"invalid number: {sign}{token.value}")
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

    def _take_select_distinct(self):
        """Consume SELECT DISTINCT. A column named distinct stays a column."""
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
        self.i += 1
        return True

    def _another_join(self):
        token = self.peek()
        return (
            token is not None
            and token.kind == "ident"
            and token.value.casefold() in _JOIN_WORDS
        )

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
        if token is not None and token.kind == "op" and token.value in "+-":
            raise QueryError(f"{label} must be a non-negative integer")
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

    def accept_op(self, *ops):
        token = self.peek()
        if token is None or token.kind != "op":
            return None
        if ops and token.value not in ops:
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


def execute(query, files=(), delimiter=",", cwd=None, header=True):
    """Run ``query`` against one or two CSV files and return original cell text.

    ``files`` is one path or an iterable of paths. Relative paths and an unquoted
    ``FROM`` or ``JOIN`` name are resolved against ``cwd`` (the process working
    directory by default). Blank fields are NULL while the predicate runs and
    empty strings in the returned rows. When ``header`` is false, every row is
    data and the columns are named ``c1``, ``c2``, and so on.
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
    if parsed.join is not None and parsed.source is None:
        raise QueryError("JOIN requires a FROM clause")
    path = resolve_source(parsed.source, files, base)
    headers, rows = load_csv(path, delimiter, header=header)
    table = _table_name(parsed.source_alias, path)
    columns = tuple(Bound(table, name, name) for name in headers)
    if parsed.join is not None:
        right_path = resolve_source(parsed.join.source, files, base)
        right_headers, right_rows = load_csv(right_path, delimiter, header=header)
        columns, rows = _equijoin(
            parsed.join, columns, rows, right_headers, right_rows,
            _table_name(parsed.join.alias, right_path),
        )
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


def _join_identity(raw):
    """Identity used by equijoins. Numeric text matches the way ``=`` does."""
    if parse_number(raw) is None:
        return ("text", raw)
    return ("num", Decimal(raw))


def _equijoin(join, left_columns, left_rows, right_headers, right_rows, right_table):
    left_columns = list(left_columns)
    left_table = left_columns[0].table if left_columns else ""
    if left_table.casefold() == right_table.casefold():
        raise QueryError(f"joined tables have the same name: {left_table}")
    right_columns = [Bound(right_table, header, header) for header in right_headers]
    overlap = {column.header.casefold() for column in left_columns} & {
        header.casefold() for header in right_headers
    }

    def keyed(column):
        if column.header.casefold() in overlap:
            return Bound(column.table, column.header, f"{column.table}\0{column.header}")
        return column

    left_columns = [keyed(column) for column in left_columns]
    right_columns = [keyed(column) for column in right_columns]
    columns = left_columns + right_columns
    if join.same_name:
        left_key = _column_in_table(join.left, left_columns, left_table).key
        right_key = _column_in_table(join.right, right_columns, right_table).key
    else:
        left_key = resolve_source_column(join.left, columns)
        right_key = resolve_source_column(join.right, columns)
        left_bound = next(column for column in columns if column.key == left_key)
        right_bound = next(column for column in columns if column.key == right_key)
        if left_bound.table.casefold() == right_bound.table.casefold():
            raise QueryError("JOIN equality must use one column from each table")
    index = {}
    for row in right_rows:
        raw = row[_source_header(right_key, right_columns)]
        if raw == "":
            continue
        index.setdefault(_join_identity(raw), []).append(row)
    left_header = _source_header(left_key, left_columns)
    right_header = _source_header(right_key, right_columns)

    def merged(left, right):
        record = {column.key: left[column.header] for column in left_columns}
        for column in right_columns:
            record[column.key] = "" if right is None else right[column.header]
        return record

    joined = []
    for left in left_rows:
        raw = left[left_header]
        matches = () if raw == "" else index.get(_join_identity(raw), ())
        if matches:
            for right in matches:
                joined.append(merged(left, right))
        elif join.kind == "left":
            joined.append(merged(left, None))
    return columns, joined


def _source_header(key, columns):
    for column in columns:
        if column.key == key:
            return column.header
    return key


def _column_in_table(ref, columns, table):
    scoped = [column for column in columns if column.table.casefold() == table.casefold()]
    matches = [
        column for column in scoped if _name_match(ref.name, ref.quoted, column.header)
    ]
    if not matches:
        raise QueryError(f"column {ref.name} is not in {table}")
    if len(matches) > 1:
        raise QueryError(f"ambiguous column: {ref.name}")
    return matches[0]


def _ensure_file(path):
    if path.is_dir():
        raise QueryError(f"CSV path is a directory: {path}")
    if not path.is_file():
        raise QueryError(f"CSV file not found: {path}")
    return path


def load_csv(path, delimiter, header=True):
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
                    if header:
                        headers = _headers(row, path, reader.line_num)
                        continue
                    headers = [f"c{index}" for index in range(1, len(row) + 1)]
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
    outputs, expr_slots = _plain_outputs(query, columns)
    _unique_outputs(outputs)
    if query.distinct:
        _require_distinct_order(query, columns, outputs)
    specs = []
    for item in query.order:
        if item.expr is not None:
            key = f"\0ord:{len(expr_slots)}"
            expr_slots.append((key, bind_calc(item.expr, columns)))
            specs.append((key, item.descending))
        else:
            specs.append((resolve_order_column(item.column, columns, outputs), item.descending))
    for row in filtered:
        for key, bound in expr_slots:
            row[key] = format_calc(eval_calc(bound, row))
    filtered = sort_rows(filtered, specs)
    names = tuple(item[0] for item in outputs)
    table = [tuple(row[item[1]] for item in outputs) for row in filtered]
    if query.distinct:
        table = _dedupe(table)
    numeric = tuple(_output_numeric(item[2]) for item in outputs)
    if not any(numeric):
        numeric = ()
    start = query.offset
    stop = None if query.limit is None else start + query.limit
    return QueryResult(names, tuple(table[start:stop]), numeric)


def _plain_outputs(query, columns):
    """Project a non-grouped query. Expression values are filled in later."""
    if query.star:
        outputs = [(column.header, column.key, ("column", column.key)) for column in columns]
        return outputs, []
    outputs = []
    slots = []
    for item in query.columns:
        if item.expr is not None:
            key = f"\0sel:{len(slots)}"
            slots.append((key, bind_calc(item.expr, columns)))
            name = item.alias.name if item.alias is not None else item.label
            numeric = _expr_numeric(item.expr)
            outputs.append((name, key, ("expr", None, numeric)))
            continue
        if item.aggregate is not None:
            raise QueryError("internal error: aggregate in a non-grouped query")
        bound = resolve_bound(item.column, columns)
        name = item.alias.name if item.alias is not None else bound.header
        outputs.append((name, bound.key, ("column", bound.key)))
    return outputs, slots


def _is_grouped(query):
    if query.group or query.having is not None:
        return True
    for item in (*query.columns, *query.order):
        if item.aggregate is not None or _contains_aggregate(item.expr):
            return True
    return False


def _contains_aggregate(expr):
    if expr is None:
        return False
    if isinstance(expr, Aggregate):
        return True
    if isinstance(expr, (BinOp, Compare, Logical)):
        return _contains_aggregate(expr.left) or _contains_aggregate(expr.right)
    if isinstance(expr, (UnaryOp, Paren, NotExpr)):
        return _contains_aggregate(expr.expr)
    if isinstance(expr, (IsNull, Like)):
        return _contains_aggregate(expr.value)
    if isinstance(expr, InList):
        return _contains_aggregate(expr.value) or any(_contains_aggregate(option) for option in expr.options)
    return False


def _dedupe(rows):
    seen = set()
    kept = []
    for row in rows:
        if row in seen:
            continue
        seen.add(row)
        kept.append(row)
    return kept


def _display_key(key, columns):
    for column in columns:
        if column.key == key:
            return column.header
    return key


def _require_distinct_order(query, columns, outputs):
    selected = {item[1] for item in outputs}
    for item in query.order:
        if item.aggregate is not None or item.expr is not None:
            raise QueryError("ORDER BY columns must appear in the SELECT DISTINCT list")
        source = resolve_order_column(item.column, columns, outputs)
        if source not in selected:
            raise QueryError(
                f"column {_display_key(source, columns)} must appear in the SELECT DISTINCT list"
            )


def _evaluate_grouped(query, columns, rows):
    group_headers = []
    seen = set()
    for ref in query.group:
        bound = resolve_bound(ref, columns)
        if bound.key in seen:
            raise QueryError(f"duplicate GROUP BY column: {bound.header}")
        seen.add(bound.key)
        group_headers.append(bound.key)

    outputs = []
    hidden = []
    group_keys = set(group_headers)
    for item in query.columns:
        if item.expr is not None:
            found = []
            bound_expr = bind_calc(item.expr, columns, group_keys, found)
            for spec in found:
                if not any(spec == out_spec for _name, out_spec in outputs):
                    hidden.append((_hidden_aggregate_key(spec), spec))
            name = item.alias.name if item.alias is not None else item.label
            outputs.append((name, ("expr", bound_expr, _expr_numeric(item.expr))))
            continue
        if item.aggregate is not None:
            spec = _aggregate_spec(item.aggregate, columns)
            name = item.alias.name if item.alias is not None else _aggregate_label(spec)
            outputs.append((name, spec))
            continue
        bound = resolve_bound(item.column, columns)
        if bound.key not in seen:
            raise QueryError(f"column {bound.header} must appear in GROUP BY or an aggregate")
        name = item.alias.name if item.alias is not None else bound.header
        outputs.append((name, ("column", bound.key)))
    _unique_outputs(outputs)
    if query.having is not None:
        for aggregate in _iter_aggregates(query.having):
            spec = _aggregate_spec(aggregate, columns)
            if not any(spec == out_spec for _name, out_spec in outputs):
                hidden.append((_hidden_aggregate_key(spec), spec))
    having = None
    if query.having is not None:
        having = bind(query.having, columns, (outputs, group_headers, hidden))

    order_fields = []
    for item in query.order:
        if query.distinct and (item.aggregate is not None or item.expr is not None):
            spec = None if item.aggregate is None else _aggregate_spec(item.aggregate, columns)
            if spec is None or not any(spec == out_spec for _name, out_spec in outputs):
                raise QueryError("ORDER BY columns must appear in the SELECT DISTINCT list")
        field, extra = _resolve_grouped_order(item, outputs, group_headers, columns, hidden)
        if query.distinct and not _selected_group_field(field, outputs):
            raise QueryError("ORDER BY columns must appear in the SELECT DISTINCT list")
        order_fields.append((field, item.descending))
        if extra is not None:
            hidden.append(extra)

    grouped = _group_rows(rows, group_headers, outputs, hidden)
    if having is not None:
        grouped = [row for row in grouped if eval_expr(having, row) is True]
    grouped = sort_rows(grouped, order_fields)
    names = tuple(name for name, _spec in outputs)
    table = [tuple(row[name] for name, _spec in outputs) for row in grouped]
    if query.distinct:
        table = _dedupe(table)
    numeric = tuple(_output_numeric(spec) for _name, spec in outputs)
    start = query.offset
    stop = None if query.limit is None else start + query.limit
    return QueryResult(names, tuple(table[start:stop]), numeric)


def _aggregate_spec(aggregate, columns):
    if aggregate.star:
        return ("agg", aggregate.function, None, "*", False)
    bound = resolve_bound(aggregate.argument, columns)
    return ("agg", aggregate.function, bound.key, bound.header, aggregate.distinct)


def _aggregate_label(spec):
    function = spec[1].lower()
    if spec[2] is None:
        return f"{function}(*)"
    prefix = "distinct " if spec[4] else ""
    return f"{function}({prefix}{spec[3]})"


def _hidden_aggregate_key(spec):
    argument = "*" if spec[2] is None else spec[2]
    flag = "d" if spec[4] else "a"
    return f"\0{spec[1]}:{flag}:{argument}"


def _selected_group_field(field, outputs):
    if any(name == field for name, _spec in outputs):
        return True
    return any(spec == ("column", field) for _name, spec in outputs)


def _output_numeric(spec):
    if spec[0] == "agg":
        return spec[1] in _NUMERIC_AGGS
    if spec[0] == "expr":
        return bool(spec[2])
    return False


def _expr_numeric(expr):
    if isinstance(expr, Paren):
        return _expr_numeric(expr.expr)
    if isinstance(expr, UnaryOp):
        return True
    if isinstance(expr, BinOp):
        return expr.op != "||"
    if isinstance(expr, Literal):
        return expr.kind == "number"
    if isinstance(expr, Aggregate):
        return expr.function in _NUMERIC_AGGS
    return False


def _iter_aggregates(expr):
    if isinstance(expr, Aggregate):
        yield expr
    elif isinstance(expr, (BinOp, Compare, Logical)):
        yield from _iter_aggregates(expr.left)
        yield from _iter_aggregates(expr.right)
    elif isinstance(expr, (UnaryOp, Paren, NotExpr)):
        yield from _iter_aggregates(expr.expr)
    elif isinstance(expr, (IsNull, Like)):
        yield from _iter_aggregates(expr.value)
    elif isinstance(expr, InList):
        yield from _iter_aggregates(expr.value)
        for option in expr.options:
            yield from _iter_aggregates(option)


def _resolve_grouped_order(item, outputs, group_headers, columns, hidden):
    if item.expr is not None:
        found = []
        bound_expr = bind_calc(item.expr, columns, set(group_headers), found)
        for spec in found:
            if not any(spec == out_spec for _name, out_spec in outputs) and not any(
                spec == hidden_spec for _name, hidden_spec in hidden
            ):
                hidden.append((_hidden_aggregate_key(spec), spec))
        key = f"\0ord:{len(hidden)}"
        return key, (key, ("expr", bound_expr, _expr_numeric(item.expr)))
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
    if bound.key in group_headers:
        return bound.key, None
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
            computed[spec] = _compute_spec(spec, members, computed)
    for name, spec in outputs:
        record[name] = computed[spec]
    for name, spec in hidden:
        if spec not in computed:
            computed[spec] = _compute_spec(spec, members, computed)
        record[name] = computed[spec]
    return record


def _compute_spec(spec, members, cache):
    if spec in cache:
        return cache[spec]
    if spec[0] == "expr":
        for agg_spec in _agg_specs(spec[1]):
            _compute_spec(agg_spec, members, cache)
        row = dict(members[0]) if members else {}
        for cached, value in cache.items():
            if cached[0] == "agg":
                row[_hidden_aggregate_key(cached)] = value
        value = format_calc(eval_calc(spec[1], row))
        cache[spec] = value
        return value
    if spec[0] == "column":
        value = members[0][spec[1]] if members else ""
        cache[spec] = value
        return value
    function, key, display, distinct = spec[1], spec[2], spec[3], spec[4]
    if function == "COUNT" and key is None:
        cache[spec] = str(len(members))
        return cache[spec]
    values = []
    seen = set()
    for row in members:
        raw = row[key]
        if raw == "" or (distinct and raw in seen):
            continue
        seen.add(raw)
        values.append(raw)
    if function in {"MIN", "MAX"}:
        cache[spec] = _min_max(function, values)
        return cache[spec]
    if function == "COUNT":
        cache[spec] = str(len(values))
        return cache[spec]
    numbers = []
    for raw in values:
        if parse_number(raw) is None:
            raise QueryError(f"{function.lower()}({display}): {raw!r} is not a number")
        numbers.append(Decimal(raw))
    if not numbers:
        cache[spec] = ""
        return ""
    total = sum(numbers, Decimal(0))
    if function == "SUM":
        cache[spec] = _format_decimal(total)
        return cache[spec]
    if function == "AVG":
        cache[spec] = _format_decimal(total / Decimal(len(numbers)))
        return cache[spec]
    raise QueryError(f"internal error: unexpected aggregate {function}")


def _min_max(function, values):
    if not values:
        return ""
    if all(parse_number(raw) is not None for raw in values):
        best = values[0]
        best_key = parse_number(best)
        for raw in values[1:]:
            number = parse_number(raw)
            if function == "MIN" and number < best_key:
                best, best_key = raw, number
            elif function == "MAX" and number > best_key:
                best, best_key = raw, number
        return best
    best = values[0]
    for raw in values[1:]:
        if (function == "MIN" and raw < best) or (function == "MAX" and raw > best):
            best = raw
    return best


def _agg_specs(expr):
    if isinstance(expr, AggRef) and expr.spec:
        yield expr.spec
    elif isinstance(expr, (BinOp, Compare, Logical)):
        yield from _agg_specs(expr.left)
        yield from _agg_specs(expr.right)
    elif isinstance(expr, (UnaryOp, Paren, NotExpr)):
        yield from _agg_specs(expr.expr)
    elif isinstance(expr, (IsNull, Like)):
        yield from _agg_specs(expr.value)
    elif isinstance(expr, InList):
        yield from _agg_specs(expr.value)
        for option in expr.options:
            yield from _agg_specs(option)


def _column_label(ref):
    def ident(name, quoted):
        if not quoted:
            return name
        return '"' + name.replace('"', '""') + '"'

    name = ident(ref.name, ref.quoted)
    if ref.qualifier is None:
        return name
    return f"{ident(ref.qualifier, ref.qualifier_quoted)}.{name}"


def _aggregate_node_label(aggregate):
    function = aggregate.function.lower()
    if aggregate.star:
        return f"{function}(*)"
    prefix = "distinct " if aggregate.distinct else ""
    return f"{function}({prefix}{_column_label(aggregate.argument)})"


def bind_calc(expr, columns, group_keys=None, found=None):
    """Bind a calculation. ``group_keys`` restricts columns to a grouped query."""
    if isinstance(expr, Paren):
        return Paren(bind_calc(expr.expr, columns, group_keys, found))
    if isinstance(expr, UnaryOp):
        return UnaryOp(expr.op, bind_calc(expr.expr, columns, group_keys, found))
    if isinstance(expr, BinOp):
        return BinOp(
            expr.op,
            bind_calc(expr.left, columns, group_keys, found),
            bind_calc(expr.right, columns, group_keys, found),
        )
    if isinstance(expr, Literal):
        return expr
    if isinstance(expr, Aggregate):
        if found is None:
            raise QueryError("aggregates are not allowed in WHERE")
        spec = _aggregate_spec(expr, columns)
        found.append(spec)
        return AggRef(_hidden_aggregate_key(spec), expr.function in _NUMERIC_AGGS, spec)
    if isinstance(expr, ColumnRef):
        bound = resolve_bound(expr, columns)
        if group_keys is not None and bound.key not in group_keys:
            raise QueryError(f"column {bound.header} must appear in GROUP BY or an aggregate")
        return Field(bound.key)
    raise QueryError(f"internal error: unexpected expression {type(expr).__name__}")


def eval_calc(expr, row):
    """Evaluate a calculation to ``None`` or ``(kind, value)``."""
    if isinstance(expr, Paren):
        return eval_calc(expr.expr, row)
    if isinstance(expr, Field):
        raw = row[expr.name]
        if raw == "":
            return None
        return ("text", raw)
    if isinstance(expr, Literal):
        if expr.value is None:
            return None
        if expr.kind == "number":
            return ("num", expr.value)
        return ("text", expr.value)
    if isinstance(expr, AggRef):
        raw = row[expr.key]
        if raw == "":
            return None
        if expr.numeric:
            number = parse_number(raw)
            if number is not None:
                return ("num", number)
        return ("text", raw)
    if isinstance(expr, UnaryOp):
        value = eval_calc(expr.expr, row)
        if value is None:
            return None
        number = _calc_number(value)
        if expr.op == "-":
            return ("num", -number)
        return ("num", number)
    if isinstance(expr, BinOp):
        left = eval_calc(expr.left, row)
        right = eval_calc(expr.right, row)
        if left is None or right is None:
            return None
        if expr.op == "||":
            return ("text", _calc_text(left) + _calc_text(right))
        left_number = _calc_number(left)
        right_number = _calc_number(right)
        if expr.op == "+":
            return ("num", left_number + right_number)
        if expr.op == "-":
            return ("num", left_number - right_number)
        if expr.op == "*":
            return ("num", left_number * right_number)
        if expr.op == "/":
            if right_number == 0:
                raise QueryError("division by zero")
            return ("num", left_number / right_number)
    raise QueryError(f"internal error: unexpected expression {type(expr).__name__}")


def _calc_number(value):
    if value[0] == "num":
        return value[1]
    number = parse_number(value[1]) if isinstance(value[1], str) else None
    if number is None:
        shown = value[1]
        raise QueryError(f"{shown!r} is not a number")
    return number


def _calc_text(value):
    if value[0] == "num":
        return _format_decimal(value[1])
    return value[1]


def format_calc(value):
    if value is None:
        return ""
    if value[0] == "num":
        return _format_decimal(value[1])
    return value[1]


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
        return [(column.header, column.key) for column in columns]
    outputs = []
    for item in query.columns:
        bound = resolve_bound(item.column, columns)
        output = item.alias.name if item.alias is not None else bound.header
        outputs.append((output, bound.key))
    return outputs


def _unique_outputs(outputs):
    seen = {}
    for item in outputs:
        name = item[0]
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
    return resolve_bound(ref, columns).key


def resolve_order_column(ref, columns, outputs):
    """Prefer a SELECT alias, then a source column. WHERE cannot see aliases."""
    if ref.qualifier is None:
        folded = None if ref.quoted else ref.name.casefold()
        for item in outputs:
            output_name, source = item[0], item[1]
            if ref.quoted and output_name == ref.name:
                return source
            if folded is not None and output_name.casefold() == folded:
                return source
    return resolve_source_column(ref, columns)


def bind(expr, columns, having=None):
    if expr is None or isinstance(expr, (Literal, Field, AggRef)):
        return expr
    if isinstance(expr, Paren):
        return Paren(bind(expr.expr, columns, having))
    if isinstance(expr, UnaryOp):
        return UnaryOp(expr.op, bind(expr.expr, columns, having))
    if isinstance(expr, BinOp):
        return BinOp(
            expr.op,
            bind(expr.left, columns, having),
            bind(expr.right, columns, having),
        )
    if isinstance(expr, Aggregate):
        if having is None:
            raise QueryError("aggregates are not allowed in WHERE")
        outputs, _group_headers, hidden = having
        spec = _aggregate_spec(expr, columns)
        numeric = expr.function in _NUMERIC_AGGS
        for name, out_spec in outputs:
            if out_spec == spec:
                return AggRef(name, numeric, spec)
        hidden_key = _hidden_aggregate_key(spec)
        if not any(hidden_key == name for name, _spec in hidden):
            hidden.append((hidden_key, spec))
        return AggRef(hidden_key, numeric, spec)
    if isinstance(expr, ColumnRef):
        if having is None:
            return Field(resolve_source_column(expr, columns))
        outputs, group_headers, _hidden = having
        if expr.qualifier is None:
            if expr.quoted:
                for name, _spec in outputs:
                    if name == expr.name:
                        return Field(name)
            else:
                folded = expr.name.casefold()
                for name, _spec in outputs:
                    if name.casefold() == folded:
                        return Field(name)
        bound = resolve_bound(expr, columns)
        if bound.key in group_headers:
            return Field(bound.key)
        raise QueryError(f"column {bound.header} must appear in GROUP BY or an aggregate")
    if isinstance(expr, Compare):
        return Compare(
            expr.op,
            bind(expr.left, columns, having),
            bind(expr.right, columns, having),
        )
    if isinstance(expr, IsNull):
        return IsNull(bind(expr.value, columns, having), expr.negated)
    if isinstance(expr, Like):
        return Like(bind(expr.value, columns, having), expr.pattern, expr.negated)
    if isinstance(expr, InList):
        options = tuple(bind(option, columns, having) for option in expr.options)
        return InList(bind(expr.value, columns, having), options, expr.negated)
    if isinstance(expr, NotExpr):
        return NotExpr(bind(expr.expr, columns, having))
    if isinstance(expr, Logical):
        return Logical(
            expr.op,
            bind(expr.left, columns, having),
            bind(expr.right, columns, having),
        )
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
    if isinstance(expr, Paren):
        return eval_value(expr.expr, row)
    if isinstance(expr, (BinOp, UnaryOp)):
        value = eval_calc(expr, row)
        if value is None:
            return None, "number"
        if value[0] == "num":
            return value[1], "number"
        return value[1], "string"
    if isinstance(expr, AggRef):
        raw = row[expr.key]
        if raw == "":
            return None, "number"
        if expr.numeric:
            number = parse_number(raw)
            if number is None:
                return None, "number"
            return number, "number"
        return raw, "column"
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


def render_table(result):
    """Render rows as aligned text. Newlines and tabs in cells are escaped."""

    def show(value):
        return (
            value.replace("\\", "\\\\")
            .replace("\r", "\\r")
            .replace("\n", "\\n")
            .replace("\t", "\\t")
        )

    header = [show(column) for column in result.columns]
    body = [[show(value) for value in row] for row in result.rows]
    widths = [len(cell) for cell in header]
    for row in body:
        for index, cell in enumerate(row):
            widths[index] = max(widths[index], len(cell))

    def line(cells):
        padded = [cell.ljust(width) for cell, width in zip(cells, widths)]
        return "  ".join(padded).rstrip()

    separator = "  ".join("-" * width for width in widths).rstrip()
    lines = [line(header), separator]
    lines.extend(line(row) for row in body)
    return "\n".join(lines) + "\n"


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
        description=(
            "Query CSV files with SELECT, WHERE, JOIN, GROUP BY, HAVING, "
            "DISTINCT, ORDER BY, and LIMIT."
        ),
        epilog=_EPILOG,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument(
        "--format",
        choices=("table", "csv", "json"),
        help="output format: table, csv, or json (default: csv)",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="write JSON; same as --format json",
    )
    parser.add_argument(
        "--header-less",
        action="store_true",
        help="treat every input row as data and name columns c1, c2, ...",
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
        result = execute(
            args.query,
            args.files,
            delimiter=args.delimiter,
            header=not args.header_less,
        )
        if args.format and args.json and args.format != "json":
            raise QueryError("--json conflicts with --format " + args.format)
        output_format = args.format or ("json" if args.json else "csv")
        if output_format == "json":
            text = render_json(result)
        elif output_format == "table":
            text = render_table(result)
        else:
            text = render_csv(result, args.delimiter)
        sys.stdout.write(text)
    except QueryError as exc:
        print(f"{parser.prog}: error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

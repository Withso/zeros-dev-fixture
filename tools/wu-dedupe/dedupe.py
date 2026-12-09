#!/usr/bin/env python3
"""Remove duplicate lines, keeping the first occurrence and the original order.

Lines are divided with ``str.splitlines``, so ``\\n``, ``\\r\\n``, and ``\\r``
are all separators. Comparison is exact: spaces and letter case count.
``--ignore-case`` compares with ``str.casefold`` and keeps the first spelling.
``--count`` prefixes each kept line with its number of occurrences and a tab.
``--ignore-blank`` drops empty lines. A line of spaces is kept.
``--repeated`` prints a kept line only when it occurred more than once.
Each kept line is written with a ``\\n`` ending.

    python3 tools/wu-dedupe/dedupe.py
    python3 tools/wu-dedupe/dedupe.py notes.txt other.txt
    python3 tools/wu-dedupe/dedupe.py --ignore-case notes.txt
    python3 tools/wu-dedupe/dedupe.py --count notes.txt
    python3 tools/wu-dedupe/dedupe.py --ignore-blank notes.txt
    python3 tools/wu-dedupe/dedupe.py --repeated notes.txt
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Iterable
from pathlib import Path


class DedupeError(ValueError):
    """The input could not be read or was not text."""


def counted_lines(
    lines: Iterable[str], *, ignore_case: bool = False, ignore_blank: bool = False
) -> list[tuple[str, int]]:
    """Return ``(first spelling, count)`` pairs in the order lines first appeared.

    ``lines`` are already separated. This function does not split text.
    With ``ignore_case``, the key is ``str.casefold``.
    With ``ignore_blank``, empty lines are left out. Lines of spaces stay.
    """
    order: list[str] = []
    counts: dict[str, int] = {}
    spellings: dict[str, str] = {}
    for line in lines:
        if ignore_blank and line == "":
            continue
        key = line.casefold() if ignore_case else line
        if key not in counts:
            counts[key] = 0
            spellings[key] = line
            order.append(key)
        counts[key] += 1
    return [(spellings[key], counts[key]) for key in order]


def unique_lines(
    lines: Iterable[str], *, ignore_case: bool = False, ignore_blank: bool = False
) -> list[str]:
    """Return the first copy of each line, in the order the copies appeared.

    ``lines`` are already separated. This function does not split text.
    With ``ignore_case``, the key is ``str.casefold`` and the original
    spelling of the first copy is the one that is kept.
    With ``ignore_blank``, empty lines are left out.
    """
    return [
        line
        for line, _count in counted_lines(
            lines, ignore_case=ignore_case, ignore_blank=ignore_blank
        )
    ]


def dedupe_text(
    text: str,
    *,
    ignore_case: bool = False,
    count: bool = False,
    ignore_blank: bool = False,
    repeated: bool = False,
) -> str:
    """Drop duplicate lines in ``text`` and end each kept line with ``\\n``.

    An empty string stays empty. A final input line with no newline still
    gets one on the way out, which keeps every output record terminated.
    ``ignore_case`` folds letter case and keeps the first spelling.
    ``count`` prefixes each kept line with its occurrences and a tab.
    ``ignore_blank`` drops empty lines and keeps lines that contain spaces.
    ``repeated`` keeps a line only when its count is greater than one.
    """
    if not isinstance(text, str):
        raise DedupeError("text must be a string")
    rows = _select(
        counted_lines(
            text.splitlines(), ignore_case=ignore_case, ignore_blank=ignore_blank
        ),
        repeated=repeated,
    )
    if count:
        return _render_counts(rows)
    return _render([line for line, _count in rows])


def _select(rows: list[tuple[str, int]], *, repeated: bool) -> list[tuple[str, int]]:
    if not repeated:
        return rows
    return [(line, count) for line, count in rows if count > 1]


def _render(lines: list[str]) -> str:
    if not lines:
        return ""
    return "".join(f"{line}\n" for line in lines)


def _render_counts(rows: list[tuple[str, int]]) -> str:
    if not rows:
        return ""
    return "".join(f"{count}\t{line}\n" for line, count in rows)


def _read(path: str) -> str:
    if path == "-":
        return sys.stdin.read()
    try:
        return Path(path).read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        raise DedupeError(f"cannot read {path}: {exc}") from exc


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="wu-dedupe",
        description=(
            "Remove duplicate lines, keeping the first occurrence "
            "and the original order."
        ),
    )
    parser.add_argument(
        "-i",
        "--ignore-case",
        action="store_true",
        help="treat lines that differ only by letter case as duplicates",
    )
    parser.add_argument(
        "-c",
        "--count",
        action="store_true",
        help="prefix each kept line with how many times it occurred",
    )
    parser.add_argument(
        "-b",
        "--ignore-blank",
        action="store_true",
        help="drop empty lines; lines that contain spaces are kept",
    )
    parser.add_argument(
        "-d",
        "--repeated",
        action="store_true",
        help="print only lines that occurred more than once",
    )
    parser.add_argument(
        "files",
        nargs="*",
        help="input files in read order (default: stdin). Use - to read stdin.",
    )
    args = parser.parse_args(argv)
    paths = args.files or ["-"]
    try:
        lines: list[str] = []
        for path in paths:
            lines.extend(_read(path).splitlines())
        rows = _select(
            counted_lines(
                lines,
                ignore_case=args.ignore_case,
                ignore_blank=args.ignore_blank,
            ),
            repeated=args.repeated,
        )
        if args.count:
            sys.stdout.write(_render_counts(rows))
        else:
            sys.stdout.write(_render([line for line, _count in rows]))
    except DedupeError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

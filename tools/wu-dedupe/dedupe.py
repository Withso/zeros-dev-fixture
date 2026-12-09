#!/usr/bin/env python3
"""Remove duplicate lines, keeping the first occurrence and the original order.

Lines are divided with ``str.splitlines``, so ``\\n``, ``\\r\\n``, and ``\\r``
are all separators. Comparison is exact: spaces and letter case count.
``--ignore-case`` compares with ``str.casefold`` and keeps the first spelling.
Each kept line is written with a ``\\n`` ending.

    python3 tools/wu-dedupe/dedupe.py
    python3 tools/wu-dedupe/dedupe.py notes.txt other.txt
    python3 tools/wu-dedupe/dedupe.py --ignore-case notes.txt
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Iterable
from pathlib import Path


class DedupeError(ValueError):
    """The input could not be read or was not text."""


def unique_lines(lines: Iterable[str], *, ignore_case: bool = False) -> list[str]:
    """Return the first copy of each line, in the order the copies appeared.

    ``lines`` are already separated. This function does not split text.
    With ``ignore_case``, the key is ``str.casefold`` and the original
    spelling of the first copy is the one that is kept.
    """
    seen: set[str] = set()
    kept: list[str] = []
    for line in lines:
        key = line.casefold() if ignore_case else line
        if key in seen:
            continue
        seen.add(key)
        kept.append(line)
    return kept


def dedupe_text(text: str, *, ignore_case: bool = False) -> str:
    """Drop duplicate lines in ``text`` and end each kept line with ``\\n``.

    An empty string stays empty. A final input line with no newline still
    gets one on the way out, which keeps every output record terminated.
    ``ignore_case`` folds letter case and keeps the first spelling.
    """
    if not isinstance(text, str):
        raise DedupeError("text must be a string")
    return _render(unique_lines(text.splitlines(), ignore_case=ignore_case))


def _render(lines: list[str]) -> str:
    if not lines:
        return ""
    return "".join(f"{line}\n" for line in lines)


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
        sys.stdout.write(_render(unique_lines(lines, ignore_case=args.ignore_case)))
    except DedupeError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Remove duplicate lines, keeping the first occurrence and the original order.

Lines are divided with ``str.splitlines``, so ``\\n``, ``\\r\\n``, and ``\\r``
are all separators. Comparison is exact: spaces and letter case count.
Each kept line is written with a ``\\n`` ending.

    python3 tools/wu-dedupe/dedupe.py
    python3 tools/wu-dedupe/dedupe.py notes.txt other.txt
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Iterable
from pathlib import Path


class DedupeError(ValueError):
    """The input could not be read or was not text."""


def unique_lines(lines: Iterable[str]) -> list[str]:
    """Return the first copy of each line, in the order the copies appeared.

    ``lines`` are already separated. This function does not split text.
    """
    seen: set[str] = set()
    kept: list[str] = []
    for line in lines:
        if line in seen:
            continue
        seen.add(line)
        kept.append(line)
    return kept


def dedupe_text(text: str) -> str:
    """Drop duplicate lines in ``text`` and end each kept line with ``\\n``.

    An empty string stays empty. A final input line with no newline still
    gets one on the way out, which keeps every output record terminated.
    """
    if not isinstance(text, str):
        raise DedupeError("text must be a string")
    return _render(unique_lines(text.splitlines()))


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
        sys.stdout.write(_render(unique_lines(lines)))
    except DedupeError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Report Markdown links with missing relative files or Markdown anchors."""

import argparse
from dataclasses import dataclass
import os
from pathlib import Path
import re
import unicodedata
from urllib.parse import unquote, urlsplit

from markdown_it import MarkdownIt


MARKDOWN_SUFFIXES = {".md", ".markdown"}
SCHEME = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*:")


@dataclass(frozen=True)
class BrokenLink:
    source: Path
    target: str
    resolved: Path
    fragment: str | None = None


def markdown_files(root):
    """Include untracked and hidden Markdown files, but never Git internals."""
    def onerror(error):
        raise error

    for directory, dirs, files in os.walk(root, onerror=onerror):
        dirs[:] = sorted(name for name in dirs if name != ".git")
        for name in sorted(files):
            path = Path(directory) / name
            if path.suffix.lower() in MARKDOWN_SUFFIXES:
                yield path


def link_targets(tokens):
    for token in tokens:
        attribute = {"link_open": "href", "image": "src"}.get(token.type)
        if attribute:
            target = token.attrGet(attribute)
            if target is not None:
                yield target
        if token.children:
            yield from link_targets(token.children)


def heading_text(tokens):
    """Use visible inline text, including code and image alt text, for slugs."""
    parts = []
    for token in tokens:
        if token.type in {"text", "code_inline"}:
            parts.append(token.content)
        elif token.type in {"softbreak", "hardbreak"}:
            parts.append(" ")
        elif token.children:
            parts.append(heading_text(token.children))
    return "".join(parts)


def heading_anchors(tokens):
    """Generate GitHub-style slugs and disambiguate duplicates in source order."""
    anchors = set()
    for index, token in enumerate(tokens):
        # Fenced/indented code is a separate token, so apparent headings inside
        # it never contribute anchors or consume duplicate suffixes.
        if token.type != "heading_open":
            continue
        text = heading_text(tokens[index + 1].children or []).lower()
        base = "".join(
            char for char in text
            if char in " -_" or unicodedata.category(char)[0] in "LMN"
        ).replace(" ", "-")
        slug = base
        suffix = 0
        while slug in anchors:
            suffix += 1
            slug = f"{base}-{suffix}"
        anchors.add(slug)
    return anchors


def load_document(source, parser, documents):
    key = source.resolve()
    if key not in documents:
        tokens = parser.parse(source.read_text(encoding="utf-8"))
        documents[key] = (tokens, heading_anchors(tokens))
    return documents[key]


def check_file(source, parser, documents=None):
    if documents is None:
        documents = {}
    tokens, _ = load_document(source, parser, documents)
    for target in link_targets(tokens):
        # Root-relative web URLs, protocol-relative URLs, and all URI schemes
        # are outside the scope of a relative filesystem link check.
        if target.startswith("/") or SCHEME.match(target):
            continue
        url = urlsplit(target)
        path = unquote(url.path)
        fragment = unquote(url.fragment)
        resolved = source.parent / path if path else source
        if not resolved.exists():
            yield BrokenLink(source, target, resolved)
        elif fragment and resolved.is_file() and resolved.suffix.lower() in MARKDOWN_SUFFIXES:
            _, anchors = load_document(resolved, parser, documents)
            if fragment not in anchors:
                yield BrokenLink(source, target, resolved, fragment)


def scan(root):
    parser = MarkdownIt("commonmark")
    documents = {}
    files = list(markdown_files(root))
    broken = [link for source in files for link in check_file(source, parser, documents)]
    return len(files), broken


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument(
        "root", nargs="?", type=Path, default=Path(__file__).resolve().parents[2],
        help="directory to scan recursively (default: this repository)",
    )
    args = cli.parse_args(argv)
    root = args.root.resolve()
    if not root.is_dir():
        cli.error(f"not a directory: {root}")
    try:
        count, broken = scan(root)
    except (OSError, UnicodeError, ValueError) as error:
        cli.exit(2, f"Unable to scan {root}: {error}\n")
    for link in broken:
        missing = (f"anchor #{link.fragment} in {link.resolved}"
                   if link.fragment is not None else str(link.resolved))
        print(f"{link.source.relative_to(root)}: {link.target} -> missing {missing}")
    print(f"Checked {count} Markdown files; {len(broken)} broken relative link(s).")
    return 1 if broken else 0


if __name__ == "__main__":
    raise SystemExit(main())

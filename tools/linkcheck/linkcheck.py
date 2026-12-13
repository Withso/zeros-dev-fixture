#!/usr/bin/env python3
"""Report Markdown links with missing relative files or Markdown anchors."""

import argparse
from dataclasses import dataclass
from difflib import get_close_matches
from fnmatch import fnmatchcase
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import posixpath
import re
import sys
import unicodedata
from urllib.parse import unquote, urlsplit

from markdown_it import MarkdownIt


MARKDOWN_SUFFIXES = {".md", ".markdown"}
IGNORED_DIRECTORIES = {
    ".git", ".hg", ".svn", ".venv", "venv", "node_modules", "__pycache__",
    "build", "dist", "target", "vendor", "coverage", ".cache", ".next", ".nuxt",
    ".output", ".svelte-kit", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".tox", ".nox",
}
SCHEME = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*:")


@dataclass(frozen=True)
class BrokenLink:
    source: Path
    target: str
    resolved: Path
    fragment: str | None = None
    line: int = 1
    suggestion: str | None = None


def scan_summary(count, broken):
    # A failed scan has unknown totals, not a successful zero-link result.
    return {"scanned_files": count, "broken_links": len(broken) if count is not None else None}


def emit_json(count=None, broken=(), root=None, errors=()):
    """Use relative paths and stable key order so reports are reproducible."""
    print(json.dumps({
        "checked_files": count,
        "summary": scan_summary(count, broken),
        "broken_links": [
            {
                "source": link.source.relative_to(root).as_posix(),
                "target": link.target,
                "resolved": Path(os.path.relpath(link.resolved, root)).as_posix(),
                "fragment": link.fragment,
                "kind": "missing_anchor" if link.fragment is not None else "missing_file",
                "line": link.line,
                "suggestion": link.suggestion,
            }
            for link in broken
        ],
        "errors": list(errors),
    }, ensure_ascii=False, indent=2, sort_keys=True))


class ArgumentParser(argparse.ArgumentParser):
    json_output = False

    def error(self, message):
        if self.json_output:
            emit_json(errors=[message])
            self.exit(2)
        super().error(message)


@dataclass(frozen=True)
class PathPattern:
    value: str
    rooted: bool
    directory_only: bool


def normalize_filter(pattern):
    # Accept either separator in CLI filters, independently of the host OS.
    # Preserve anchoring before normalization: ./README.md is root-only,
    # whereas README.md matches that basename at any depth.
    path = pattern.replace("\\", "/")
    if not path:
        raise ValueError("filter patterns must not be empty")
    rooted = "/" in path.rstrip("/") or path.startswith("/")
    value = posixpath.normpath(path.lstrip("/"))
    if value == ".." or value.startswith("../"):
        raise ValueError(f"filter must stay within the scan root: {pattern}")
    return PathPattern(value, rooted, path.endswith("/"))


def matches_filter(relative, patterns, is_dir=False):
    """Match a path or containing directory against normalized patterns."""
    if any(pattern.value == "." for pattern in patterns):
        return True
    for candidate in (relative, *relative.parents):
        if candidate == Path("."):
            continue
        for pattern in patterns:
            if pattern.directory_only and candidate == relative and not is_dir:
                continue
            value = candidate.as_posix() if pattern.rooted else candidate.name
            if fnmatchcase(value, pattern.value):
                return True
    return False


def markdown_files(root, includes=(), excludes=()):
    """Select Markdown sources, pruning ignored/excluded directories first."""
    def onerror(error):
        raise error

    base = root.parent if root.is_file() else root
    includes = tuple(normalize_filter(pattern) for pattern in includes)
    excludes = tuple(normalize_filter(pattern) for pattern in excludes)

    def selected(path):
        relative = path.relative_to(base)
        return (
            path.suffix.lower() in MARKDOWN_SUFFIXES
            and not matches_filter(relative, excludes)
            and (not includes or matches_filter(relative, includes))
        )

    if root.is_file():
        if selected(root):
            yield root
        return

    for directory, dirs, files in os.walk(root, onerror=onerror):
        dirs[:] = sorted(
            name for name in dirs
            if name not in IGNORED_DIRECTORIES
            and not (Path(directory) / name).is_symlink()
            and not matches_filter((Path(directory) / name).relative_to(base), excludes, is_dir=True)
        )
        for name in sorted(files):
            path = Path(directory) / name
            if selected(path):
                yield path


def link_occurrences(tokens, line=1):
    """Yield destinations and the start line of their containing Markdown block."""
    for token in tokens:
        token_line = token.map[0] + 1 if token.map else line
        attribute = {"link_open": "href", "image": "src"}.get(token.type)
        if attribute:
            target = token.attrGet(attribute)
            if target is not None:
                yield target, token_line
        # An image's children describe alt text, which renders as plain text.
        # They may contain parsed links or images, but neither is navigable.
        # A surrounding link remains a separate link_open token and is checked.
        if token.children and token.type != "image":
            yield from link_occurrences(token.children, token_line)


def link_targets(tokens):
    """Extract rendered destinations from fully parsed CommonMark tokens."""
    for target, _ in link_occurrences(tokens):
        yield target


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


class HTMLAnchors(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.anchors = set()

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if value and (name == "id" or tag == "a" and name == "name"):
                self.anchors.add(value)


def html_anchors(tokens):
    parser = HTMLAnchors()
    for token in tokens:
        if token.type in {"html_inline", "html_block"}:
            parser.feed(token.content)
        elif token.children and token.type != "image":
            parser.anchors.update(html_anchors(token.children))
    parser.close()
    return parser.anchors


def load_document(source, parser, documents):
    key = source.resolve()
    if key not in documents:
        try:
            content = source.read_text(encoding="utf-8")
        except (OSError, UnicodeError) as error:
            raise OSError(f"cannot read {source}: {error}") from error
        tokens = parser.parse(content)
        documents[key] = (tokens, heading_anchors(tokens) | html_anchors(tokens))
    return documents[key]


def check_file(source, parser, documents=None):
    if documents is None:
        documents = {}
    tokens, _ = load_document(source, parser, documents)
    for target, line in link_occurrences(tokens):
        # Root-relative web URLs, protocol-relative URLs, and all URI schemes
        # are outside the scope of a relative filesystem link check.
        if target.startswith("/") or SCHEME.match(target):
            continue
        url = urlsplit(target)
        path = unquote(url.path)
        fragment = unquote(url.fragment)
        resolved = source.parent / path if path else source
        if not resolved.exists():
            yield BrokenLink(source, target, resolved, line=line)
        elif fragment and resolved.is_file() and resolved.suffix.lower() in MARKDOWN_SUFFIXES:
            _, anchors = load_document(resolved, parser, documents)
            if fragment not in anchors:
                suggestions = get_close_matches(fragment, sorted(anchors), n=1, cutoff=0.6)
                yield BrokenLink(source, target, resolved, fragment, line,
                                 suggestions[0] if suggestions else None)


def scan(root, includes=(), excludes=(), trace=None):
    parser = MarkdownIt("commonmark")
    documents = {}
    files = sorted(markdown_files(root, includes, excludes))
    broken = []
    for source in files:
        try:
            failures = list(check_file(source, parser, documents))
        except (OSError, UnicodeError, ValueError, RuntimeError):
            if trace is not None:
                trace(source, None)
            raise
        broken.extend(failures)
        if trace is not None:
            trace(source, len(failures))
    return len(files), broken


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    cli = ArgumentParser(
        description=__doc__,
        epilog="Exit codes: 0 = no broken links, 1 = broken links, 2 = usage/read error. "
               "See tools/linkcheck/README.md for local and CI examples.",
    )
    cli.json_output = "--json" in argv
    cli.add_argument("--json", action="store_true", help="emit a deterministic JSON report")
    cli.add_argument("-v", "--verbose", action="store_true",
                     help="trace each scanned source file and its broken-link count to stderr")
    cli.add_argument("--include", action="append", default=[], metavar="GLOB",
                     help="include matching source files/directories (repeatable)")
    cli.add_argument("--exclude", action="append", default=[], metavar="GLOB",
                     help="exclude matching source files/directories (repeatable; takes precedence)")
    cli.add_argument(
        "root", nargs="?", type=Path, default=Path(__file__).resolve().parents[2],
        help="Markdown file or directory to scan (default: this repository)",
    )
    args = cli.parse_args(argv)
    try:
        # Normalize the parent but preserve a final file symlink: its links
        # belong to the directory containing the alias, just as in traversal.
        target = args.root.parent.resolve() / args.root.name
        if target.is_dir():
            target = target.resolve()
        elif not (target.is_file() and target.suffix.lower() in MARKDOWN_SUFFIXES):
            cli.error(f"not a Markdown file or directory: {target}")
    except (OSError, ValueError, RuntimeError) as error:
        cli.error(f"unable to resolve scan path {args.root}: {error}")
    root = target.parent if target.is_file() else target

    def trace(source, count):
        status = "scan failed" if count is None else f"{count} broken link(s)"
        print(f"[scan] {source.relative_to(root).as_posix()}: {status}", file=sys.stderr)

    try:
        count, broken = scan(target, args.include, args.exclude, trace if args.verbose else None)
    except (OSError, UnicodeError, ValueError, RuntimeError) as error:
        if args.json:
            emit_json(errors=[f"Unable to scan {root}: {error}"])
            return 2
        cli.exit(2, f"Unable to scan {root}: {error}\n")
    if args.json:
        emit_json(count, broken, root)
        return 1 if broken else 0
    for link in broken:
        destination = Path(os.path.relpath(link.resolved, root)).as_posix()
        missing = (f"anchor #{link.fragment} in {destination}"
                   if link.fragment is not None else f"file {destination}")
        hint = f"; did you mean #{link.suggestion}?" if link.suggestion is not None else ""
        print(f"{link.source.relative_to(root).as_posix()}:{link.line}: "
              f"{link.target} -> missing {missing}{hint}")
    summary = scan_summary(count, broken)
    print(f"Checked {summary['scanned_files']} Markdown files; "
          f"{summary['broken_links']} broken relative link(s).")
    return 1 if broken else 0


if __name__ == "__main__":
    raise SystemExit(main())

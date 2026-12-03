# Markdown link checker

From the repository root, install the parser and run the checker and tests:

```sh
python3 -m venv /tmp/linkcheck-venv
/tmp/linkcheck-venv/bin/pip install -r tools/linkcheck/requirements.txt
/tmp/linkcheck-venv/bin/python tools/linkcheck/linkcheck.py
/tmp/linkcheck-venv/bin/python -m unittest discover -s tools/linkcheck/tests -v
```

An optional directory argument limits the scan:

```sh
/tmp/linkcheck-venv/bin/python tools/linkcheck/linkcheck.py tools/linkcheck/tests/fixtures/valid
```

The default root is this repository, regardless of the current working
directory. The checker recursively reads `.md` and `.markdown` files (case
insensitive), including hidden and untracked files. It skips `.git` directories
and does not follow directory symlinks.

CommonMark inline links, images, and defined reference links are checked relative
to the source file. Percent-encoded paths and fragments are decoded once;
query strings are ignored. Files and directories are valid targets.

Nonempty fragments targeting Markdown files must match a heading anchor,
including fragment-only links to the current document. GitHub-style heading
slugs use lowercase visible text, remove punctuation, replace spaces with
hyphens, and append numeric suffixes for duplicates. Unicode letters and marks,
numbers, underscores, and hyphens are preserved. ATX (`#`) and setext headings
are supported, including inline formatting. Fragments are case sensitive.

Fenced and indented code contributes neither links nor headings. External URLs,
URI schemes, root-relative URLs, comments, and raw HTML links are not checked.
Explicit HTML anchors, undefined reference labels, and fragments on non-Markdown
files are not validated.

Each failure reports the source, link destination, and missing file or anchor.
Exit status is `0` for no broken links, `1` for broken links, and `2` for a usage
or read error.

The repository scan includes the deliberately broken fixtures in
`tests/fixtures/broken/index.md` and `tests/fixtures/anchors/broken/index.md`, so
it should report their fourteen failures and exit with status `1`. The valid
fixture scans and unit tests should pass.

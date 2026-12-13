# Markdown link checker

Check relative Markdown links and local anchors without network requests.
Python 3.10 or newer is required. From the root of a local checkout, create an
isolated environment, install the parser, run the tests, and check documentation:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r tools/linkcheck/requirements.txt
.venv/bin/python -m unittest discover -s tools/linkcheck/tests -v
.venv/bin/python tools/linkcheck/linkcheck.py \
  --exclude 'tools/linkcheck/tests/fixtures/broken/' \
  --exclude 'tools/linkcheck/tests/fixtures/anchors/broken/' \
  --exclude 'tools/linkcheck/tests/fixtures/parsing/broken/'
```

Those exclusions cover only the intentionally broken fixtures; the passing
fixtures are still scanned. To inspect every eligible Markdown file, run the
default command without exclusions:

```sh
.venv/bin/python tools/linkcheck/linkcheck.py
```

This repository currently has 21 eligible Markdown files and 25 deliberate
failures in its three `broken` fixture directories. The full scan therefore
exits with status `1`; these are expected test cases, not unexpected findings.
The first example checks 18 files and should exit with status `0`.

An optional Markdown file or directory argument limits the scan:

```sh
.venv/bin/python tools/linkcheck/linkcheck.py tools/linkcheck/tests/fixtures/valid
.venv/bin/python tools/linkcheck/linkcheck.py README.md --json
```

For GitHub Actions, the following workflow runs the tests and documentation
check, fails on broken links or scan errors, and saves the JSON report even when
the checker fails. Save it as `.github/workflows/linkcheck.yml` to enable it:

```yaml
name: Markdown links
on: [push, pull_request]
permissions:
  contents: read
jobs:
  linkcheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.12'
      - run: python -m pip install -r tools/linkcheck/requirements.txt
      - run: python -m unittest discover -s tools/linkcheck/tests -v
      - name: Check documentation
        run: |
          python tools/linkcheck/linkcheck.py \
            --exclude 'tools/linkcheck/tests/fixtures/broken/' \
            --exclude 'tools/linkcheck/tests/fixtures/anchors/broken/' \
            --exclude 'tools/linkcheck/tests/fixtures/parsing/broken/' \
            --json > linkcheck-report.json
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: linkcheck-report
          path: linkcheck-report.json
          if-no-files-found: ignore
```

Other CI systems can run the same install, test, and check commands after
checking out the repository. Preserve the checker's exit status; redirecting
stdout to a report file does not change it. Adjust the fixture exclusions if
you copy this tool into another repository.

Repeat `--include GLOB` and `--exclude GLOB` to select source files or
directories. For example, scan the repository while excluding intentional
failure fixtures:

```sh
.venv/bin/python tools/linkcheck/linkcheck.py --exclude 'broken/' --json
.venv/bin/python tools/linkcheck/linkcheck.py --include 'tools/' --exclude 'tests/'
```

Filters are case-sensitive shell-style patterns (`*`, `?`, `[abc]`). Patterns
without a slash match basenames at any depth; patterns containing a slash match
paths relative to the scan directory (or a single file's parent). `*` can span
path separators. Prefix a pattern with `./` or `/` to anchor it at the scan root:
`--exclude './README.md'` excludes only the root file, while
`--exclude 'README.md'` excludes that basename in every directory. Leading `/`
means the scan root, not an absolute filesystem path. Filters accept both `/`
and `\` separators and normalize repeated separators and `.`/`..` components.
Empty patterns and paths escaping the root are errors; `--exclude '.'` excludes
the whole scan. A trailing slash restricts a pattern to directories. Matching
a directory selects or excludes its descendants. Includes are combined with
OR; exclusions take precedence. With no includes, all Markdown files are
eligible. An empty selection succeeds with zero files checked. Quote patterns
to prevent shell expansion.

Filters only control which source files are scanned. Link destinations are
still checked, including heading anchors in excluded Markdown files.

The default root is this repository, regardless of the current working
directory. The checker recursively reads `.md` and `.markdown` files (case
insensitive), including hidden and untracked files. It prunes these common
generated and metadata subdirectories at any depth, along with explicitly
excluded directories:

- `.git`, `.hg`, `.svn`, `.venv`, `venv`, `node_modules`, `__pycache__`
- `build`, `dist`, `target`, `vendor`, `coverage`
- `.cache`, `.next`, `.nuxt`, `.output`, `.svelte-kit`
- `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `.tox`, `.nox`

These are exact directory names: files such as `build.md` and directories such
as `dist-docs` remain eligible. Includes do not override these ignores. Pass an
ignored directory or file directly as the scan target to inspect it explicitly.

Directory symlinks encountered during traversal are skipped, including loops.
File symlinks are scanned under their alias paths, with relative links resolved
from the alias's directory, consistently for directory and single-file scans.
Different source paths with the same filename remain separate. Link destinations
may themselves be symlinks, including paths through directory symlinks. Dangling
or cyclic destination symlinks are broken links; unreadable Markdown source
symlinks are scan errors (exit status `2`).

CommonMark inline links, images, and defined reference links are checked relative
to the source file. Percent-encoded paths and fragments are decoded once;
query strings are ignored. Files and directories are valid targets.

Parsing follows CommonMark across the entire document: multiline labels,
destinations and titles; full, collapsed and shortcut reference links; escaped
punctuation; and balanced nested parentheses in destinations are supported.
Reference labels ignore case and normalize whitespace; the first definition
wins. Unused definitions are not checked. Images use the same destination and
reference rules as links. A linked image checks both the enclosing link and the
image source, while link-like markup inside image alt text is treated as text.

Nonempty fragments targeting Markdown files must match a heading anchor,
including fragment-only links to the current document. GitHub-style heading
slugs use lowercase visible text, remove punctuation, replace spaces with
hyphens, and append numeric suffixes for duplicates. Unicode letters and marks,
numbers, underscores, and hyphens are preserved. ATX (`#`) and setext headings
are supported, including inline formatting. Explicit HTML `id` attributes and
legacy `<a name="...">` anchors are also recognized, with HTML entities decoded.
Code, comments, and image alt text do not define HTML anchors. Fragments are
case sensitive.

Fenced and indented code contributes neither links nor headings. External URLs,
URI schemes, root-relative URLs, comments, and raw HTML links are not checked.
Undefined reference labels and fragments on non-Markdown files are not validated.

Each failure reports `source:line`, the parsed link destination, and the missing
file or anchor. Source and destination paths are relative to the scan root.
Line numbers are one-based and identify the start of the containing Markdown
block, not necessarily the precise link line within a multiline paragraph.
Reference links point to their usage block rather than the definition. For
example:

```text
docs/guide.md:3: ../missing.md -> missing file missing.md
docs/guide.md:5: #Existing -> missing anchor #Existing in docs/guide.md; did you mean #existing?
Checked 1 Markdown files; 2 broken relative link(s).
```

For a missing file, inspect the resolved path: destinations are relative to the
source file, not the repository root. Check filename case and URL encoding
(`%20` for a space, `%23` for a literal `#` in a filename). For a missing anchor,
check the rendered heading slug, duplicate suffix, or explicit HTML anchor.
Suggestions identify similar existing anchors; they do not rewrite links or
make a failure pass. Read errors name the source file that could not be read.

| Exit status | Meaning | Next step |
| --- | --- | --- |
| `0` | No broken links in selected files | Check `checked_files` if filters may have selected nothing. |
| `1` | Missing files or anchors | Fix the reported links or explicitly exclude intentional fixtures. |
| `2` | Invalid arguments or a scan/read error | Correct the path, filter, permissions, encoding, or unreadable symlink. |

With `--json`, stdout contains one JSON object with `checked_files`,
`broken_links`, `errors`, and `summary`. The summary contains `scanned_files`
and `broken_links` counts; the existing `checked_files` count and detailed
`broken_links` array remain available. Text output ends with the same totals:
`Checked N Markdown files; M broken relative link(s).` Counts include only
selected source files and count each broken link occurrence, including repeated
destinations. Markdown targets read solely to validate anchors are not additional
scanned source files. An empty selection reports zero for both counts.

Each broken link has `source`, `target`, `resolved`,
`fragment`, `kind` (`missing_file` or `missing_anchor`), `line`, and `suggestion`.
`line` has the same block-start meaning as in text mode; `suggestion` contains a
similar anchor without `#`, or null. Paths are relative
to the scan directory, use `/`, and may start with `../` for destinations outside
it. `target` contains the parser-normalized URL (Markdown escapes and entities
resolved, spaces percent-encoded); `fragment` is decoded for a
missing anchor and is otherwise null. Files are sorted by path, links retain
source order, and JSON keys are sorted, so successful scans and broken-link
reports are reproducible across runs and checkout locations.

JSON mode uses the same exit codes. Usage and read errors produce an `errors`
entry, `checked_files: null`, and an empty `broken_links` array, with exit status
`2`; both summary counts are null because the scan did not complete. Partial
scan results are not returned. Error messages may contain absolute
paths. `--help` always displays ordinary help text.

Pass `--verbose` (or `-v`) for a concise trace on stderr. It lists each scanned
source file and its broken-link count, in sorted path order, and marks a file
whose scan failed. Ignored files and targets read only for anchor checks do not
appear in the trace. Verbosity does not change stdout or exit status; JSON
reports remain a single valid JSON object. For example:

```sh
.venv/bin/python tools/linkcheck/linkcheck.py tools/linkcheck/tests/fixtures/valid \
  --json --verbose > linkcheck-report.json
```

The stderr trace is:

```text
[scan] index.md: 0 broken link(s)
[scan] nested/page.markdown: 0 broken link(s)
[scan] target.md: 0 broken link(s)
```

The report contains:

```json
{
  "broken_links": [],
  "checked_files": 3,
  "errors": [],
  "summary": {"broken_links": 0, "scanned_files": 3}
}
```

The repository scan includes the deliberately broken fixtures in
`tests/fixtures/broken/index.md`, `tests/fixtures/anchors/broken/index.md`, and
`tests/fixtures/parsing/broken/index.md`, so it should report their twenty-five
failures and exit with status `1`. The valid fixture scans and unit tests should
pass. The parsing fixtures also exercise multiline and reference links, escaped
punctuation, nested parentheses, and image alt text.

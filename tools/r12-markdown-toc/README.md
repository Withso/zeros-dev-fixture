# r12-markdown-toc

<!-- r12-markdown-toc:start -->
- [r12-markdown-toc](#r12-markdown-toc)
  - [Usage](#usage)
  - [Options](#options)
  - [Headings](#headings)
  - [Fixtures](#fixtures)
<!-- r12-markdown-toc:end -->

Insert or update a table of contents in Markdown files, and check that the
list is current without writing.

Requires Node.js 22.18 or newer. From this directory:

```bash
node src/cli.ts --help
node src/cli.ts fixtures/guide.md
node src/cli.ts --check fixtures/current.md
npm test
```

`npm test` typechecks the project and runs the tests.

## Usage

Pass one or more Markdown files. The command rewrites each file that is out
of date and prints `updated <file>` for every file it writes. A file that is
already current is left untouched.

```bash
node src/cli.ts README.md docs/guide.md
node src/cli.ts --stdout chapter.md
node src/cli.ts --check fixtures/current.md fixtures/stale.md
node src/cli.ts --stdin < chapter.md
```

`--stdin` reads one Markdown document and writes the updated document to
standard output. It does not take file arguments. `--check` reports
`standard input` when that document is out of date. `--lint`, `--dry-run`,
and `--check --format` label it `stdin`. `--fix` writes the repaired
document to standard output.

`--strip` removes the table of contents and does not insert a new one. A
blank line left on both sides of the region is collapsed. A file with no
region is left unchanged. `--check` exits 1 when a region is present and
does not write. `--dry-run` prints the removal as a diff.

`--dry-run` prints a unified diff and does not edit the file. `--insert-after`
places a new table of contents after the first matching line. A line inside
fenced code or an HTML comment is not a match. An existing table-of-contents
region is updated where it already stands.

`--links-only` writes a standalone index instead of editing the Markdown
files. A directory adds the `.md` files in that folder, sorted by name, and
does not search subfolders. Each file is a link, and its other headings are
nested under that link. `--title` sets the index heading. `--output` is the
index file. `--check` exits 1 when that file is missing or different.
`--dry-run` prints the index diff.

`--lint` reports heading problems and does not write. Each line is
`<file>:<line>: <message>`, and the command exits 1 when it finds any. An
empty heading has no visible text. A heading skips a level when it is more
than one level deeper than the heading before it. The first heading does
not skip. A duplicate heading is the same visible text more than once in
one file. Matching is case-sensitive, and an empty heading is reported
only as empty. A duplicate title is the same level-1 heading text in more than
one file. `--json` prints those results as JSON on standard output. A
directory adds the `.md` files in that folder, sorted by name, and does not
search subfolders.

`--fix` repairs skipped heading levels. A heading that jumps from `h1` to
`h3` becomes `h2`, and the next heading is compared with that repaired
level. Empty headings stay empty. Headings inside fenced code, comments,
and the table of contents stay as they are, and the table of contents is
not rewritten. Changed files are reported as `updated <file>`. `--fix
--dry-run` prints the repair as a diff and does not write.

`--fix-links` rewrites a broken link that points at a heading in the same
file. The replacement is the heading anchor with the smallest edit distance.
When two anchors are equally close, the earlier heading wins. Links that
already match, links to other files, images, and links inside code or the
table of contents stay as they are. Each change is printed as
`<file>:<line>: #old -> #new`. The file is written only when a link changes.

`--check-links` reports those same links and does not write. Each line goes
to standard error, and the command exits 1 when it finds any. A directory
adds the `.md` files in that folder, sorted by name, and does not search
subfolders.

`--contents` places one line after the opening marker and before the list.
A blank line separates that label from the entries. The label stays inside
the markers, so it is not listed as a heading. `--check` treats a missing
or different label as out of date.

`--stdout` prints the updated document and does not edit the file. `--check`
prints nothing and exits 0 when every file is current. Otherwise it prints
`<file>: table of contents is out of date` for each stale file and exits 1.
It never writes. `--check --format json` and `--check --format markdown`
print which files are out of date and why. The report goes to standard
output. A missing table of contents lists the entries that would be added.
A stale list names each unexpected and missing entry. Current files are
omitted. With `--links-only`, the report describes the index file.

## Options

| Option | Meaning |
| --- | --- |
| `--check` | Exit 1 when a table of contents is missing or stale. Do not write. |
| `--format <name>` | With `--check`, report stale files as `json` or `markdown`, including why each one is out of date. |
| `--lint` | Report skipped heading levels, empty headings, repeated headings in a file, and duplicate titles across files. Do not write. |
| `--fix` | Raise skipped headings so each one is only one level deeper than the heading before it. |
| `--json` | Print `--lint` results as JSON on standard output. |
| `--fix-links` | Rewrite broken same-file heading links to the closest heading anchor and report each change. |
| `--check-links` | Report those broken links and the closest heading anchor. Do not write. |
| `--strip` | Remove the table of contents and do not insert a new one. |
| `--dry-run` | Print a unified diff of the update and do not write. |
| `--stdout` | Print updated Markdown instead of editing files. |
| `--stdin` | Read one Markdown document from standard input and write the result to standard output. |
| `--min-level <N>` | Smallest heading level to include, from 1 to 6. The default is 1. |
| `--max-level <N>` | Largest heading level to include, from 1 to 6. The default is 6. |
| `--min-depth <N>` | Shallowest nested list level to keep, from 1 to 6. The default is 1. |
| `--max-depth <N>` | Deepest nested list level to keep, from 1 to 6. The default is 6. |
| `--toc-style <name>` | `bullets` (default) or `numbers`. |
| `--bullet <marker>` | List marker: `-`, `*`, `+`, or `1.`. The default is `-`. |
| `--numbered` | Number the list. Same as `--bullet 1.`. |
| `--include <pattern>` | Keep headings whose text matches this regular expression. Repeat to combine patterns. With no pattern, every heading is eligible. |
| `--exclude <pattern>` | Omit headings whose text matches this regular expression. Repeat to combine patterns. |
| `--ignore-case` | Match `--include` and `--exclude` patterns without case. |
| `--skip-title` | Omit the first heading when it is a level-1 title. |
| `--skip-details` | Omit headings inside an HTML `<details>` element. They still use an anchor. |
| `--start <text>` | Opening marker line. |
| `--end <text>` | Closing marker line. |
| `--contents <text>` | Line placed inside the table of contents, before the list. |
| `--insert-after <text>` | Insert a new table of contents after the first line equal to `<text>`. |
| `--links-only` | Write one index of links for a directory or a list of Markdown files. Do not edit those files. |
| `--title <text>` | Heading of the `--links-only` index. The default is `Index`. |
| `--output <file>` | File that receives the `--links-only` index. |
| `--version` | Print `r12-markdown-toc <version>` and exit. |
| `-h`, `--help` | Show help. |

The default markers are:

```html
<!-- r12-markdown-toc:start -->
<!-- r12-markdown-toc:end -->
```

## Headings

ATX headings (`#` through `######`) and setext headings are listed. A setext
heading is a paragraph followed by a line of `=` or `-`. Several lines in
that paragraph are joined with a space. Headings inside fenced code,
indented code, block quotes, lists, and HTML comments are ignored. A leading
YAML front matter block, opened and closed by `---`, is not scanned.
`--skip-details` also omits a heading when an HTML `<details>` element is
already open at the start of its line. The line that opens the element can
still be a heading. Tags inside fenced code or an HTML comment do not open
or close it. An omitted heading stays in the document and still uses its
anchor.

The list is nested. `--toc-style bullets`, the default, uses `-`.
`--bullet` can use `*`, `+`, or `1.` instead. `--numbered` is the same as
`--bullet 1.`. The last of `--toc-style`, `--bullet`, and `--numbered`
wins. `--toc-style numbers` uses `1.`, `2.`, and so on. Each deeper heading is
indented under its parent. Depth is counted from the shallowest heading
that remains after `--min-level`, `--max-level`, `--skip-title`,
`--include`, and `--exclude`. `--min-depth 2` drops that top level, and the list is indented
again from what remains. `--max-depth 1` keeps only the top level.
`--max-depth 2` adds one nested level. The defaults, 1 and 6, keep every
level. `--min-depth` cannot be greater than `--max-depth`.

`--include '^API'` keeps a heading only when its text matches. With no
`--include` pattern, every heading is eligible. Repeated `--include`
options are combined, and a heading stays eligible when any of them
matches. `--exclude '^Draft'` then drops every remaining heading whose
text matches. Patterns are unanchored. Without `--ignore-case` they are
case-sensitive, so `Draft` matches `Draft notes` and `draft` does not match
`Draft`. `--ignore-case` matches either capitalization. An omitted heading stays in the document and still
uses its anchor.

Repeated heading text gets unique anchors: the first is unchanged, and later
copies end in `-1`, `-2`, and so on. A heading omitted by `--min-depth`,
`--max-depth`, `--include`, or `--exclude` still uses its anchor. An empty
heading is labeled `(empty)`.

## Fixtures

`fixtures/` holds Markdown inputs. `fixtures/expected/` holds the documents
produced with default options. `fixtures/current.md` is already up to date.
`fixtures/stale.md` has an old list.

# r8-markdown-toc

<!-- r8-markdown-toc:start -->
- [r8-markdown-toc](#r8-markdown-toc)
  - [Usage](#usage)
  - [Options](#options)
  - [What gets listed](#what-gets-listed)
    - [Skipped headings](#skipped-headings)
    - [Setext and front matter](#setext-and-front-matter)
  - [Slugs](#slugs)
  - [Check mode](#check-mode)
  - [Fixtures](#fixtures)
<!-- r8-markdown-toc:end -->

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
already current is left untouched, including its modification time.

```bash
node src/cli.ts README.md docs/guide.md
node src/cli.ts --stdout chapter.md
node src/cli.ts --stdin < chapter.md
node src/cli.ts --stdin --format json < chapter.md
```

`--stdout` prints the updated document and does not edit the file. With more
than one file, the documents are concatenated in argument order. `--stdin`
reads one Markdown document from standard input and writes the result to
standard output. Use files or `--stdin`, not both.

`--format markdown` is the default and writes that updated document.
`--format json` writes a JSON array instead, and does not edit files. Each
element has `source`, `changed`, `headings`, and `markdown`. A heading has
`level`, `text`, `slug`, and `line`. With `--stdin`, `source` is `stdin`.
`--check --format json` still exits 1 when a document would change, and the
JSON array is the only output.

Paths are relative to the current working directory. Put `--` before a path
that starts with a dash. A path of `-` is a file name, not standard input.

## Options

| Option | Meaning |
| --- | --- |
| `--check` | Exit 1 when a table of contents is missing or stale. Do not write. |
| `--lint` | Report skipped heading levels and empty headings with file and line numbers. Do not write. |
| `--stdout` | Print updated Markdown instead of editing files. |
| `--format <name>` | `markdown` (default) or `json`. JSON is printed to standard output and does not edit files. |
| `--min-level <N>` | Smallest heading level to include, from 1 to 6. The default is 1. |
| `--max-level <N>` | Largest heading level to include, from 1 to 6. The default is 6. |
| `--min-depth <N>` | Shallowest nested list level to keep, from 1 to 6. The default is 1. |
| `--max-depth <N>` | Deepest nested list level to keep, from 1 to 6. The default is 6. |
| `--exclude <pattern>` | Omit headings whose text matches this regular expression. Repeat to combine patterns. |
| `--bullet <marker>` | List marker: `-`, `*`, `+`, or `1.`. The default is `-`. |
| `--numbered` | Number the list. Same as `--bullet 1.`. |
| `--skip-title` | Omit the first heading when it is a level-1 title. |
| `--start <text>` | Opening marker line. |
| `--end <text>` | Closing marker line. |
| `--stdin` | Read Markdown from standard input and write the result to standard output. |
| `--version` | Print `r8-markdown-toc <version>` and exit. |
| `-h`, `--help` | Show help. |

The last value wins when an option is repeated, except `--exclude`, which
adds a pattern. `--min-level` cannot be greater than `--max-level`.
`--check` cannot be combined with `--stdout`. `--lint` cannot be combined
with `--check`, `--stdout`, or `--format json`. `--min-depth` cannot be
greater than `--max-depth`. `--check`, `--stdout`, `--skip-title`,
`--numbered`, `--lint`, and `--stdin` do not take values. When both
`--numbered` and `--bullet` are set, the last one wins.

The default markers are:

```html
<!-- r8-markdown-toc:start -->
<!-- r8-markdown-toc:end -->
```

## What gets listed

ATX headings (`#` through `######`) and setext headings are listed. A setext
heading is a paragraph followed by a line of `=` or `-`. The paragraph may
be several lines, which are joined with a space. A blank line ends it, so
the following underline is not a heading. The opening `#` sequence must be
followed by a space. Four-space indented lines are code, not headings.

### Skipped headings

These lines are not headings:

- Text inside a fenced code block. A fence may be indented up to three
  spaces, and a closing fence must be at least as long as the opening one.
- HTML comments. A comment that begins a line hides the following lines
  until it closes. A comment that starts after other text hides only the
  rest of that line.
- Block quotes and list items.
- Headings between the table-of-contents markers. That region is replaced.

A leading YAML front matter block, opened and closed by a line that is only
`---`, is not scanned for headings. An unclosed `---` at the top of the file
is an ordinary line.

### Setext and front matter

```markdown
Setext title
continues here
============

Section two
------------
```

The title above is one level-1 heading, `Setext title continues here`, and
the section is level 2. A `---` line that closes front matter is not a
heading underline.

`--exclude '^Draft'` drops every heading whose text matches that regular
expression. Patterns are unanchored and case-sensitive, so `Draft` also
matches `Draft notes` and `draft` does not match `Draft`. An excluded
heading stays in the document and still uses its anchor, so a later copy of
the same text keeps the next suffix.

## Slugs

Link text is the heading with inline Markdown removed: emphasis, code spans,
links, images, and HTML tags. Backslash escapes are literal, so `\*` stays
an asterisk. Code spans keep their characters, including characters that
would otherwise be markup.

The fragment is a GitHub-style slug:

- The text is lowercased.
- Characters other than letters, marks, numbers, connector punctuation
  (such as `_`), spaces, and hyphens are removed.
- Each space becomes `-`. Removing punctuation can leave a double hyphen,
  as in `Rock & Roll` → `rock--roll`.
- The first repeated slug is unchanged. Later copies end in `-1`, `-2`, and
  so on, including a heading whose text already ends in that suffix. A
  heading omitted by `--skip-title`, `--min-depth`, `--max-depth`,
  `--exclude`, or the level range still uses up its slug.

An empty heading is labeled `(empty)`.

## Check mode

`--check` compares each file with the Markdown that would be written. When
every file matches, it prints nothing and exits 0. Otherwise it prints one
line per stale file and exits 1:

```text
docs/guide.md: table of contents is out of date
```

`--lint` prints one line for each problem, `<file>:<line>: <message>`, and
exits 1 when it finds any. It does not write. An empty heading has no
visible text. A heading skips a level when it is more than one level deeper
than the heading before it, for example `h1` followed by `h3`. The first
heading does not skip. Standard input is labeled `stdin`.

Standard input uses the label `standard input` for `--check`. `--check` never writes, and
it still reports every stale file it can read. A missing file, a directory,
a null byte, or a broken marker stops the run with an error on standard
error. Output always keeps the input's final newline, except that an empty
file gains one. A missing final newline is preserved, so it does not by
itself make `--check` fail.

Without `--check` or `--stdout`, files are updated in order. A later error
leaves earlier updates in place.

Each deeper heading is a nested list item. Depth is counted from the
shallowest heading that remains after `--min-level`, `--max-level`,
`--skip-title`, and `--exclude`. Level 1 is that top list level.
`--min-depth 2` drops the top level, and the list is indented again from
what remains. `--max-depth 2` keeps the top level and one nested level.
The defaults, 1 and 6, keep every nested level.

`--numbered` prints an ordered list, the same result as `--bullet 1.`.
Unordered markers are indented two spaces per level. An ordered child is
indented by the width of each ancestor marker, so the child of `10.` is
indented four spaces and stays inside that item. Skipping the title does
not leave the remaining entries indented, because depth starts again at
the shallowest heading that is still included.

## Fixtures

`fixtures/` holds Markdown inputs. `fixtures/expected/` holds the documents
produced with default options. `fixtures/current.md` is already up to date.
`fixtures/stale.md` has an old list. `fixtures/unclosed.md` has an opening
marker and no closing marker.

```bash
node src/cli.ts --check fixtures/current.md
node src/cli.ts --min-level 2 --skip-title fixtures/guide.md
```

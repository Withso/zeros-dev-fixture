# wu-wc

Count lines, words, and characters in UTF-8 text files or on standard input.

Requires Node.js 22.18 or newer. From this directory:

```bash
node src/cli.ts --help
node src/cli.ts samples/note.txt
npm test
```

`npm test` typechecks the project and runs the tests.

## Options

| Option | Meaning |
| --- | --- |
| `-l`, `--lines` | Print the line count. |
| `-w`, `--words` | Print the word count. |
| `-m`, `--chars` | Print the character count. |
| `-c`, `--bytes` | Print the UTF-8 byte count. |
| `--no-total` | Omit the total row when there is more than one input. |
| `--json` | Print JSON instead of a text table. |
| `--stdin` | Read UTF-8 text from standard input. |
| `--version` | Print `wu-wc <version>` from `package.json` and exit. |
| `-h`, `--help` | Show help. |

Paths are relative to the current working directory. At least one file, `-`, or `--stdin` is required. Without one of those, standard input is not read. `-` and `--stdin` both mean standard input, and passing both is an error. After `--`, every remaining argument is a file path, including `-` and names that look like options.

With no count flags, the text table has lines, then words, then characters. When one or more of `-l`, `-w`, `-m`, and `-c` are set, only those columns are printed, still in that order: lines, words, characters, then bytes. `-lwm` selects the first three. `--json` always includes lines, words, characters, and bytes. The count flags do not change the JSON shape.

## Counts

A line is a newline character (`U+000A`). A final line with no trailing newline is not counted. Carriage return, line separator (`U+2028`), and paragraph separator (`U+2029`) do not add a line.

A word is a run of characters that are not Unicode whitespace: the characters JavaScript treats as whitespace. Punctuation stays inside a word, so `don't` and `stop.` are two words and `a—b` is one. An em dash does not split a word.

A character is one Unicode code point. `😀` is one character. `é` is one character, and `e` plus a combining acute accent is two. Counts are not grapheme clusters and not UTF-16 code units.

A byte is one UTF-8 byte. `😀` is four bytes, and `é` is two. ASCII text has the same byte and character counts. `-c` and `--bytes` print that length. The default text table leaves it out.

Each input is counted on its own. Words do not continue from one file into the next or into standard input.

## Output

Text rows are tab-separated. The last field is the path as given, `-` for standard input, or `total`. No rows are space-padded. A single input does not get a total row. Two or more inputs add a final total unless `--no-total` is set. That flag also leaves the total object out of the JSON array. Nothing is written until every input has been read, so a later failure prints no table.

```bash
node src/cli.ts samples/note.txt samples/extra.txt
```

```text
2	3	14	samples/note.txt
0	2	3	samples/extra.txt
2	5	17	total
```

`samples/extra.txt` has no trailing newline, so its line count is 0.

```bash
printf 'ab c\n' | node src/cli.ts -w --stdin
```

```text
2	-
```

`--json` prints a JSON array of `{"file","lines","words","chars","bytes"}` objects, indented by two spaces, with a trailing newline. The total is an object whose `file` is `total`.

```bash
node src/cli.ts --json samples/note.txt
```

```json
[
  {
    "file": "samples/note.txt",
    "lines": 2,
    "words": 3,
    "chars": 14,
    "bytes": 14
  }
]
```

## Errors

Usage and input errors exit 1. They print `wu-wc: ...` on standard error and print nothing on standard output. A missing file, a directory, a permission or input/output error, an unknown option, a value on a flag that does not take one, and standard input given twice are all errors. `--help` and `--version` still exit 0. Help wins when both are present. A name that starts with `-` is an option unless it comes after `--`.

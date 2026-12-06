# wordfreq

Count how often each word appears in one or more UTF-8 text files.

Requires Node.js 22.18 or newer. From this directory:

```bash
node src/cli.ts --help
node src/cli.ts samples/sample.txt
npm test
```

`npm test` typechecks the project and runs the tests.

## Options

| Option | Meaning |
| --- | --- |
| `--top <N>` | Print at most N words, most frequent first. `N` is a non-negative integer. |
| `--min-length <N>` | Skip words with fewer than N characters. |
| `--ignore-case` | Fold uppercase and lowercase together. Greek final sigma matches sigma. |
| `--stopwords <file>` | Drop words listed in `<file>`. If repeated, the last path is used. |
| `--exclude-file <file>` | Drop more words from `<file>`. Repeat the option to combine lists. |
| `--format <name>` | `text` (default), `json`, or `csv`. |
| `--json` | Same as `--format json`. |
| `--version` | Print `wordfreq <version>` from `package.json` and exit. |
| `-h`, `--help` | Show help. |

Paths are relative to the current working directory. When `--json` and `--format` are both set, the last one wins.

## Words

A word is a sequence of letters. Other punctuation separates words. An apostrophe inside a word stays with it, so `don't` is one word. Straight (`'`), curly (`’`), and modifier (`ʼ`) apostrophes count as the same character. Spellings that differ only by composition, such as `é` and `e` plus a combining accent, are counted together.

`--min-length` counts characters, including apostrophes. A combining mark stays with its letter, so both forms of `café` have length 4.

## Stopwords and exclude files

`--stopwords` and `--exclude-file` use the same list format, and every word from both is dropped.

- One or more words per line.
- Blank lines are ignored.
- `#` starts a comment that runs to the end of the line.
- Words are recognized with the same rules as the input files.

`samples/stopwords.txt` and `samples/exclude.txt` are examples.

## Output

Higher counts come first. Equal counts are ordered by UTF-16 code units, so uppercase letters come before lowercase.

`text` prints `<word><TAB><count>` on each line. No rows means no output.

`json` prints a JSON array of `{"word","count"}` objects, indented by two spaces. No rows prints `[]`.

`csv` prints a header row `word,count`, then one row per word. A field that contains a comma, double quote, or line break is wrapped in double quotes, and a quote inside a field is doubled. No matching words still prints the header.

```bash
node src/cli.ts --ignore-case --stopwords samples/stopwords.txt --exclude-file samples/exclude.txt --format csv --top 2 samples/sample.txt
```

```csv
word,count
mat,3
sat,3
```

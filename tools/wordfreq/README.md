# wordfreq

Count how often each word appears in UTF-8 text files or on standard input.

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
| `--top <N>` | Print at most N rows after sorting. `N` is a non-negative integer. |
| `--phrases <N>` | Count consecutive N-word phrases. `N` is a positive integer and defaults to 1. |
| `--sort <name>` | `count` (default) or `alpha`. The last value wins. |
| `--min-length <N>` | Skip words with fewer than N characters. |
| `--ignore-case` | Fold uppercase and lowercase together. Greek final sigma matches sigma. |
| `--stopwords <file>` | Drop words listed in `<file>`. If repeated, the last path is used. |
| `--exclude-file <file>` | Drop more words from `<file>`. Repeat the option to combine lists. |
| `--format <name>` | `text` (default), `json`, or `csv`. |
| `--json` | Same as `--format json`. |
| `--output <file>` | Write the result to `<file>` instead of standard output. The last path is used. |
| `--force` | Replace an existing `--output` file. |
| `--stdin` | Read UTF-8 text from standard input and count it with any named files. |
| `--max-files <N>` | Refuse more than N named input files. The default is 100. Standard input is not counted. |
| `--summary` | After the table, print total words, unique words, and files read. |
| `--version` | Print `wordfreq <version>` from `package.json` and exit. |
| `-h`, `--help` | Show help. |

Paths are relative to the current working directory. At least one file or `--stdin` is required. Without `--stdin`, standard input is not read. When `--json` and `--format` are both set, the last one wins.

`--max-files` is checked before any input is read. A run with more named files than the limit stops immediately. Raise the limit explicitly, for example `--max-files 1000`.

A file that cannot be read because of permissions or an input/output error is reported as unreadable, with the reason. A named file or standard input that contains a null byte is treated as binary and is not counted. Stopword and exclude files are checked the same way.

`--summary` adds three plain-text lines after the text, JSON, or CSV table:

```text
total words: 3
unique words: 2
files read: 1
```

`total words` is the number of counted words or phrases, and `unique words` is how many distinct ones there are. Both are taken after stopword, exclude, and minimum-length filters, and they include rows omitted by `--top`. With `--phrases N`, each phrase counts as one word. `files read` is the number of named input files, plus one when `--stdin` is used.

```bash
printf 'cat cat dog\n' | node src/cli.ts --stdin --summary --top 1
```

```text
cat	2

total words: 3
unique words: 2
files read: 1
```

## Words

A word is a sequence of letters. Other punctuation separates words. An apostrophe inside a word stays with it, so `don't` is one word. Straight (`'`), curly (`’`), and modifier (`ʼ`) apostrophes count as the same character. Spellings that differ only by composition, such as `é` and `e` plus a combining accent, are counted together.

`--min-length` counts characters, including apostrophes. A combining mark stays with its letter, so both forms of `café` have length 4.

## Phrases

`--phrases 2` counts bigrams and `--phrases 3` counts trigrams. The default, `--phrases 1`, counts single words. Each row is N consecutive words joined with a space.

A phrase is kept only when every word passes `--min-length` and is not listed in `--stopwords` or `--exclude-file`. A word that fails a filter breaks the run, so the words on either side are not joined into a phrase. Phrases also stop at the end of each file and at the boundary between a file and standard input.

```bash
printf 'the cat sat on the mat\n' | node src/cli.ts --stdin --phrases 2 --ignore-case --stopwords samples/stopwords.txt
```

```text
cat sat	1
```

## Stopwords and exclude files

`--stopwords` and `--exclude-file` use the same list format, and every word from both is dropped.

- One or more words per line.
- Blank lines are ignored.
- `#` starts a comment that runs to the end of the line.
- Words are recognized with the same rules as the input files.

`samples/stopwords.txt` and `samples/exclude.txt` are examples.

## Output

`--sort count` is the default: higher counts come first, and equal counts are ordered by UTF-16 code units, so uppercase letters come before lowercase. `--sort alpha` orders every row by the word using that same comparison. `--top` keeps the first N rows after sorting.

`text` prints `<word><TAB><count>` on each line. No rows means no output.

`json` prints a JSON array of `{"word","count"}` objects, indented by two spaces. No rows prints `[]`.

`csv` prints a header row `word,count`, then one row per word. A field that contains a comma, double quote, or line break is wrapped in double quotes, and a quote inside a field is doubled. No matching words still prints the header.

`--output counts.txt` writes those same bytes to a file and prints nothing on standard output. If the file already exists, wordfreq exits with an error and leaves it unchanged. `--force` replaces it. `--version` and `--help` still print to standard output and do not create the output file.

```bash
node src/cli.ts --format csv --output counts.csv samples/sample.txt
```

```bash
node src/cli.ts --ignore-case --stopwords samples/stopwords.txt --exclude-file samples/exclude.txt --format csv --top 2 samples/sample.txt
```

```csv
word,count
mat,3
sat,3
```

```bash
printf 'dog dog cat\n' | node src/cli.ts --stdin --sort alpha
```

```text
cat	1
dog	2
```

# rot13

ROT13 and Caesar cipher for text. Node.js 18 or newer is required.

From the repository root:

```sh
node --test tools/wu-rot13/tests/rot13.test.js
node tools/wu-rot13/rot13.js "Hello, World!"
node tools/wu-rot13/rot13.js --shift 3 "abc"
node tools/wu-rot13/rot13.js --decode --shift 3 "def"
printf '%s' 'Secret' | node tools/wu-rot13/rot13.js
```

`A-Z` and `a-z` rotate by the shift (default 13). Punctuation, whitespace, and every other non-letter stay in place. Digits stay in place unless `--digits` (or `-D`) is set, in which case `0-9` rotate by the same integer modulo 10. ROT13 is its own inverse for letters. `--decode` applies the opposite letter shift, and the opposite digit shift when `--digits` is set. `--lower` (or `-l`) lowercases the transformed text after the rotation. `--upper` (or `-u`) uppercases it instead. Passing both is an error.

Text arguments are joined with spaces and printed with a trailing newline. `--no-newline` (or `-n`) skips that added newline. With no text arguments, the program reads stdin and writes the transformed text without adding a newline. `--file` reads a UTF-8 file the same way. `--output` (or `-o`) writes the result to a UTF-8 file instead of stdout. `--append` (or `-a`) adds to that file instead of replacing it and requires `--output`. `--group` (or `-g`) inserts a space after every n letters, skipping that space when whitespace already follows. `--reverse` (or `-r`) reverses the transformed text and leaves one trailing newline in place. `--strip` (or `-x`) drops every character that is not a letter, while `--digits` also keeps `0-9`. `--` treats the remaining arguments as text, so a value such as `--shift` can be encoded.

The letter shift is any integer taken modulo 26, so `--shift 27` matches `--shift 1` for letters and `--shift -1` rotates the other way. Digit rotation uses that same integer modulo 10, so `--shift 27` moves digits by 7. Exit status `0` means success. Exit status `2` means bad arguments or an unreadable file; those messages go to stderr.

`rot13.js --help` prints the full option list. `rot13.js --version` prints `1.0.0`.

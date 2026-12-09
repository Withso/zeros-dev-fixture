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

`A-Z` and `a-z` rotate by the shift (default 13). Digits, punctuation, whitespace, and every other character stay in place. ROT13 is its own inverse. `--decode` applies the opposite shift, which matters when the shift is not 13. `--lower` (or `-l`) lowercases the transformed text after the rotation.

Text arguments are joined with spaces and printed with a trailing newline. `--no-newline` (or `-n`) skips that added newline. With no text arguments, the program reads stdin and writes the transformed text without adding a newline. `--file` reads a UTF-8 file the same way. `--output` (or `-o`) writes the result to a UTF-8 file instead of stdout. `--` treats the remaining arguments as text, so a value such as `--shift` can be encoded.

The shift is any integer and is taken modulo 26, so `--shift 27` matches `--shift 1` and `--shift -1` rotates the other way. Exit status `0` means success. Exit status `2` means bad arguments or an unreadable file; those messages go to stderr.

`rot13.js --help` prints the full option list. `rot13.js --version` prints `1.0.0`.

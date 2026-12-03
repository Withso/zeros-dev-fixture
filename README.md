# zeros-dev-fixture
Small synthetic fixture for zeros-dev Alpha qualification

## Todo CLI (`tools/todo`)

A small dependency-free TypeScript todo CLI. It relies on Node's built-in
TypeScript type stripping, so it needs Node.js 22.18+ (or 23.6+) and no build step.

```sh
cd tools/todo
node src/cli.ts add Buy milk      # Added #1: Buy milk
node src/cli.ts add Write report  # Added #2: Write report
node src/cli.ts done 1            # Completed #1: Buy milk
node src/cli.ts list              # all todos as a table
node src/cli.ts list --pending    # only open todos (also: --done, --all)
node src/cli.ts remove 2          # Removed #2: Write report
node src/cli.ts help
```

Example `list` output:

```
ID  Done  Task
--  ----  --------
1   [x]   Buy milk
2   [ ]   Write report
```

Todos are stored as JSON in `~/.todo.json`. To use a different file, pass
`--file <path>` (or `--file=<path>`) anywhere in the command, or set `TODO_FILE`.
`--file` wins if both are given:

```sh
node src/cli.ts --file ./my-todos.json list
TODO_FILE=./my-todos.json node src/cli.ts list
```

Arguments after `--` are passed through unchanged, e.g.
`node src/cli.ts add -- remember the --file flag`.

Exit codes: `0` success, `1` runtime error (e.g. unknown id, corrupt file), `2` usage error.

Run the tests (uses `node:test`):

```sh
cd tools/todo && npm test
```

# zeros-dev-fixture
Small synthetic fixture for zeros-dev Alpha qualification

## Todo CLI (`tools/todo`)

A small, dependency-free TypeScript todo list. Node 24+ runs the `.ts` files directly; no build step is needed.

```sh
cd tools/todo
node src/cli.ts add Buy milk      # Added #1: Buy milk
node src/cli.ts list              # print todos as a table
node src/cli.ts done 1            # mark #1 complete
node src/cli.ts remove 1          # delete #1
npm test                          # run the node:test suite
```

Todos are saved as JSON in `~/.todo.json`. To use another file, pass `--file <path>` (or `--file=<path>`) anywhere in the command, or set `TODO_FILE=/path/to/file.json`. `--file` takes precedence over `TODO_FILE`.

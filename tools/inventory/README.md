# Inventory CLI

A dependency-free TypeScript CLI for inventory stored in JSON. Requires Node.js
24 or newer; Node runs the TypeScript directly, with no install or build step.

From the repository root:

```sh
cd tools/inventory
node src/cli.ts help
```

The following examples assume you are in `tools/inventory` and `stock.json` is a
new file (so item IDs start at 1):

```sh
node src/cli.ts --file ./stock.json add "Steel bolts" 4
# Added #1: Steel bolts (quantity: 4)
node src/cli.ts --file ./stock.json add Washers 20
node src/cli.ts --file ./stock.json list
node src/cli.ts --file ./stock.json search BOLT
node src/cli.ts --file ./stock.json low-stock
node src/cli.ts --file ./stock.json low-stock 20
node src/cli.ts --file ./stock.json remove 1
```

The first `list` prints:

```text
ID  Quantity  Name
1   4         Steel bolts
2   20        Washers
```

- `add <name> <quantity>` creates a new entry. Quote names containing spaces.
  Names are trimmed and cannot be blank or contain control characters such as
  tabs or newlines. Quantities must be nonnegative safe
  integers, including zero. Duplicate names are allowed and receive distinct IDs;
  adding does not restock an existing entry.
- `remove <id>` deletes the whole entry. IDs must be positive safe integers.
  Missing IDs report an error; IDs are never reused after deletion.
- `list` shows all entries in insertion order.
- `search <text...>` matches name substrings, ignoring case. Search text cannot
  be blank or contain control characters; multiple words are joined with spaces.
- `low-stock [threshold]` shows quantities **at or below** the threshold,
  including zero stock. The default threshold is **5**; custom thresholds must
  be nonnegative safe integers.
- `help`, `-h`, `--help`, or no command shows usage.

Empty lists and searches with no matches print `No items.`. List, search, and
low-stock never write data, including when the file is missing.

## Data file

Path precedence is `--file <path>` (also `--file=<path>`), then the
`INVENTORY_FILE` environment variable, then `~/.inventory.json`. Relative paths
are resolved from your current working directory. Quote paths containing spaces.
`--file` can appear before or after a command; the last occurrence wins.
Explicit and environment paths must not be whitespace-only or contain NUL
characters; spaces within valid paths are preserved.

```sh
INVENTORY_FILE=./stock.json node src/cli.ts list
node src/cli.ts list --file="./stock room.json"
node src/cli.ts --file ./stock.json add -- --file 2
```

`--` stops file-option parsing; the last example creates an item named `--file`.
Arguments after `--` still undergo the command's normal validation.

The JSON shape is `{ "nextId": 1, "items": [] }`; each item has an integer `id`,
string `name`, and integer `quantity`. A missing file starts as empty. Blank,
malformed, or structurally invalid files report errors and are not overwritten.
Saving creates missing parent directories, writes a temporary file beside the
target, and renames it over the target to avoid partially written JSON. Use one
writer at a time: simultaneous modifications are not locked.

Success output goes to stdout. Errors go to stderr with exit code **1** for
storage failures or missing item IDs, and **2** for invalid usage. Success is **0**.
Invalid numeric arguments report the supplied value and allowed range (0 through
9007199254740991 for quantities and thresholds, 1 through 9007199254740991 for IDs).
Command arguments are validated before the command reads or writes inventory.

## Source layout

`src/cli.ts` parses global options, selects the path, dispatches commands, and
formats errors. Each command lives in its own module under `src/commands/`:
`add.ts`, `remove.ts`, `list.ts`, `search.ts`, `low-stock.ts`, and `help.ts`.
`src/validation.ts` holds shared input checks, `src/table.ts` formats reports,
and `src/store.ts` handles JSON persistence.

## Tests

From `tools/inventory`:

```sh
npm test
```

This runs `node --test tests/*.test.ts test/*.test.ts`, including the edge-case
suite. Tests use isolated temporary directories
and clean them up afterward. Node strips types at runtime; it does not type-check.

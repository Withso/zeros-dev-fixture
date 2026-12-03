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

## CSV import and export

```sh
node src/cli.ts --file ./stock.json import ./incoming.csv
node src/cli.ts --file ./stock.json import ./incoming.csv --dry-run
node src/cli.ts --file ./stock.json export > ./stock.csv
```

`import <csv-file>` accepts the original two-column format or a SKU-based format.
Two-column imports append entries in CSV order, assigning fresh IDs from the
store's `nextId`. Existing items stay unchanged; duplicate names remain distinct
entries. `export` writes only CSV to stdout, in inventory order, without changing
the JSON store. Export does not take a filename argument; use shell redirection.
Choose a CSV destination different from the JSON store: the shell truncates the
redirected file before the CLI starts, even if the command later fails.
CSV contains names, quantities, and SKUs when present, not IDs or `nextId`, so it
transfers entries rather than preserving the store's ID history.

The original header is `name,quantity`, followed by two fields per record:

```csv
name,quantity
"Bolts, steel",4
"A ""premium"" washer",0
```

For additions and updates by SKU, use `sku,name,quantity`:

```csv
sku,name,quantity
BOLT-01,"Bolts, steel",0
WASHER-02,"A ""premium"" washer",12
```

A matching SKU replaces that item's name and quantity; **zero sets stock to
zero**, rather than skipping the update. Existing IDs and positions are retained.
New SKUs are appended with new IDs; omitted items stay unchanged. SKU matching
is case-sensitive after trimming surrounding whitespace. Duplicate nonempty SKUs
in one import are rejected, including duplicates created by trimming. SKU text
cannot contain control characters. Empty SKU cells represent items without SKUs
and always append; whitespace-only SKU cells are invalid. Items created by `add`
have no SKU and are never matched by name during an import.

`--dry-run` may appear before or after the CSV filename. It validates the same
input and ID capacity as a real import, then reports counts and a line for every
`ADD`, `UPDATE`, or `UNCHANGED` item, identifying its SKU, ID, name, and quantity.
Updates show old and new values. Items without SKUs are marked `SKU=(none)`.
It never creates or rewrites the JSON file, parent directories, or temporary
files, and never consumes IDs. For example, an existing BOLT-01 with quantity 4
could produce:

```text
Dry run: 1 added, 1 updated, 0 unchanged.
UPDATE SKU="BOLT-01" ID=1 name="Bolts, steel" -> "Bolts, steel" quantity=4 -> 0
ADD SKU="WASHER-02" ID=2 name="A \"premium\" washer" quantity=12
```

Run the same command without `--dry-run` to apply the import. Preview IDs reflect
the current store; a later import validates and plans again. Real SKU imports
also print the report, headed `Imported:`. An import containing only unchanged
SKU entries does not rewrite the store.

Commas inside quoted fields and escaped quotes (`""`) are supported. The parser
accepts LF, CRLF, and CR record endings, an optional UTF-8 BOM, and an optional
final newline. Invalid UTF-8 is rejected without replacing characters or writing
inventory. Quotes must enclose the entire field. Blank records, extra or
missing fields, malformed quotes, blank names, control characters in names, and
invalid quantities are rejected. Quoted newlines parse as part of a field but
are rejected by the existing name validation. Names are trimmed on import.

Every row and the required ID range are validated before a single atomic JSON
save. A bad later row imports nothing and leaves existing file contents and
`nextId` unchanged, including any earlier planned SKU updates. Invalid CSV reports
its record number and exits with code 1; invalid command arguments exit with code
2. Header-only imports do not create or rewrite the store; the original format
reports `Imported 0 items.`, and SKU/dry-run reports show zero counts. A missing or
empty inventory exports just `name,quantity`. If any item has a SKU, export uses
`sku,name,quantity` and empty SKU cells for unkeyed items; otherwise it retains the
original header. Exported fields with commas or quotes are
quoted correctly; unusual existing names with control characters can be exported
but must be cleaned before they can pass import validation.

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

`--` stops option parsing, including import's `--dry-run`; the last example creates
an item named `--file`. To import a file literally named `--dry-run`, use
`node src/cli.ts --file ./stock.json import -- --dry-run` (or `./--dry-run`).
Arguments after `--` still undergo the command's normal validation.

The JSON shape is `{ "nextId": 1, "items": [] }`; each item has an integer `id`,
string `name`, integer `quantity`, and optional unique string `sku`. Existing
stores without SKUs remain valid. Stored SKUs must be trimmed, nonblank, and free
of control characters. A missing file starts as empty. Blank,
malformed, or structurally invalid files report errors and are not overwritten.
Saving creates missing parent directories, writes a temporary file beside the
target, and renames it over the target to avoid partially written JSON. Use one
writer at a time: simultaneous modifications are not locked.

Success output goes to stdout. Errors go to stderr with exit code **1** for
storage failures, invalid CSV, or missing item IDs, and **2** for invalid usage.
Success is **0**.
Invalid numeric arguments report the supplied value and allowed range (0 through
9007199254740991 for quantities and thresholds, 1 through 9007199254740991 for IDs).
Command arguments are validated before the command reads or writes inventory.

## Source layout

`src/cli.ts` parses global options, selects the path, dispatches commands, and
formats errors. Each command lives in its own module under `src/commands/`:
`add.ts`, `remove.ts`, `list.ts`, `search.ts`, `low-stock.ts`, `import.ts`,
`export.ts`, and `help.ts`.
`src/validation.ts` holds shared input checks, `src/table.ts` formats reports,
`src/csv.ts` parses and formats CSV, and `src/store.ts` handles JSON persistence.
`src/import-plan.ts` builds the proposed inventory and report in memory, shared
by previews and committed imports.

## Tests

From `tools/inventory`:

```sh
npm test
```

This runs `node --test tests/*.test.ts test/*.test.ts`, including the edge-case
suite. Tests use isolated temporary directories
and clean them up afterward. Node strips types at runtime; it does not type-check.

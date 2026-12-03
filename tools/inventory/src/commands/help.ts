import { argumentCount } from "../validation.ts";

const HELP = `Usage: inventory [--file <path>] <command> [args]

Commands:
  add <name> <quantity>  Create an item (quote names containing spaces)
  adjust <id> <delta>    Change quantity by a signed whole number (e.g. +5 or -2)
  remove <id>           Delete an item by ID
  list [--sort <key>]    List all items
  search <text...> [--sort <key>] [--json]
                        Find names containing text, ignoring case
  low-stock [threshold] [--json]
                        List quantities <= threshold (default: 5)
  summary [threshold] [--json]
                        Report total SKUs, quantity, and low-stock count (default: 5)
  validate              Check JSON and inventory records without writing
  import <csv-file> [--dry-run]
                        Import CSV or preview additions/updates without writing
  export                Print CSV to stdout (includes SKUs when present; no IDs)
  help                  Show help (also: -h, --help; default command)

Quantities and thresholds must be nonnegative safe integers; IDs must be positive.
Adjust rejects negative resulting stock and unsafe totals; a zero delta does not write.
Names and search text must not be blank or contain control characters.
--file <path> or --file=<path> may appear anywhere before --.
Paths must not be blank or contain NUL characters.
-- stops option parsing, including --dry-run, --sort, and --json.
Path precedence: --file, INVENTORY_FILE, ~/.inventory.json.
list/search support --sort <key> or --sort=<key>: sku, name, or quantity.
Sorts are ascending; text uses case-sensitive UTF-16 order, quantities use numeric order.
Ties use ascending IDs; missing SKUs sort last. Default: existing inventory order.
Summary is read-only. Total SKUs counts all entries, including entries without a SKU.
Summary low-stock count uses quantity <= threshold, matching low-stock.
Validate exits 0 for valid or missing stores, 1 for invalid/unreadable files,
and 2 for invalid usage. Blank files are invalid; missing stores count as empty.
search/low-stock --json prints an array of matching items ([] for no matches).
summary --json prints an object. JSON is indented by two spaces; errors use stderr.
Import validates all CSV rows before saving; invalid CSV leaves the store unchanged.
CSV headers: name,quantity (append) or sku,name,quantity (update matching SKUs).
SKUs are trimmed and case-sensitive. Empty SKU cells append unkeyed items.
--dry-run reports ADD, UPDATE, and UNCHANGED rows; it never writes the store.
SKU imports replace names and quantities (including zero), preserving existing IDs.
Examples:
  node src/cli.ts --file ./stock.json adjust 1 +5
  node src/cli.ts --file ./stock.json adjust 1 -2
  node src/cli.ts list --sort sku
  node src/cli.ts search bolts --sort quantity
  node src/cli.ts search bolts --sort quantity --json
  node src/cli.ts low-stock 0 --json
  node src/cli.ts summary
  node src/cli.ts --file ./stock.json summary 10 --json
  node src/cli.ts --file ./stock.json validate
  node src/cli.ts --file ./stock.json import ./incoming.csv
  node src/cli.ts --file ./stock.json import ./incoming.csv --dry-run
  node src/cli.ts --file ./stock.json export > ./stock.csv
Exit codes: 0 success, 1 storage/CSV/missing-item error, 2 invalid usage.`;

export function help(args: string[]): string {
  argumentCount(args, 0, 0, "help (no arguments)");
  return HELP;
}

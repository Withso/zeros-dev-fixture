import { argumentCount } from "../validation.ts";

const HELP = `Usage: inventory [--file <path>] <command> [args]

Commands:
  add <name> <quantity>  Create an item (quote names containing spaces)
  remove <id>           Delete an item by ID
  list                  List all items
  search <text...>       Find names containing text, ignoring case
  low-stock [threshold]  List quantities <= threshold (default: 5)
  import <csv-file> [--dry-run]
                        Import CSV or preview additions/updates without writing
  export                Print CSV to stdout (includes SKUs when present; no IDs)
  help                  Show help (also: -h, --help; default command)

Quantities and thresholds must be nonnegative safe integers; IDs must be positive.
Names and search text must not be blank or contain control characters.
--file <path> or --file=<path> may appear anywhere before --.
Paths must not be blank or contain NUL characters.
-- stops option parsing, including --dry-run. Path precedence: --file, INVENTORY_FILE, ~/.inventory.json.
Import validates all CSV rows before saving; invalid CSV leaves the store unchanged.
CSV headers: name,quantity (append) or sku,name,quantity (update matching SKUs).
SKUs are trimmed and case-sensitive. Empty SKU cells append unkeyed items.
--dry-run reports ADD, UPDATE, and UNCHANGED rows; it never writes the store.
SKU imports replace names and quantities (including zero), preserving existing IDs.
Examples:
  node src/cli.ts --file ./stock.json import ./incoming.csv
  node src/cli.ts --file ./stock.json import ./incoming.csv --dry-run
  node src/cli.ts --file ./stock.json export > ./stock.csv
Exit codes: 0 success, 1 storage/CSV/missing-item error, 2 invalid usage.`;

export function help(args: string[]): string {
  argumentCount(args, 0, 0, "help (no arguments)");
  return HELP;
}

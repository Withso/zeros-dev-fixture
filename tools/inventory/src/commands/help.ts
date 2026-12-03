import { argumentCount } from "../validation.ts";

const HELP = `Usage: inventory [--file <path>] <command> [args]

Commands:
  add <name> <quantity>  Create an item (quote names containing spaces)
  remove <id>           Delete an item by ID
  list                  List all items
  search <text...>       Find names containing text, ignoring case
  low-stock [threshold]  List quantities <= threshold (default: 5)
  help                  Show help (also: -h, --help; default command)

Quantities and thresholds must be nonnegative safe integers; IDs must be positive.
Names and search text must not be blank or contain control characters.
--file <path> or --file=<path> may appear anywhere before --.
Paths must not be blank or contain NUL characters.
-- stops option parsing. Path precedence: --file, INVENTORY_FILE, ~/.inventory.json.
Exit codes: 0 success, 1 storage/missing-item error, 2 invalid usage.`;

export function help(args: string[]): string {
  argumentCount(args, 0, 0, "help (no arguments)");
  return HELP;
}

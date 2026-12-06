import { UsageError } from "../errors.ts";
import { MAX_TAG_COUNT, MAX_TAG_LENGTH, MAX_TEXT_LENGTH } from "../limits.ts";
import { ok, type RunResult } from "../result.ts";

export const USAGE = `Usage: todo7 [--file <path>] <command> [args]

Commands:
  add <text...> [--tag <tag>]... [--due <YYYY-MM-DD>]
                  Add a todo. Text must not be blank or contain control
                  characters, and must be at most ${MAX_TEXT_LENGTH} characters.
                  Repeat --tag or pass a comma-separated list. At most ${MAX_TAG_COUNT}
                  unique tags are stored; matching tags that differ only by case
                  count once. A tag starts with an ASCII letter or digit and then
                  may use ASCII letters, digits, underscores, and hyphens
                  (${MAX_TAG_LENGTH} characters max).
                  --priority is low, normal, or high (default: normal).
  list [--all|--pending|--done] [--tag <tag>]... [--priority <level>] [--sort priority]
       [--overdue] [--due-before <YYYY-MM-DD>] [--due-on <YYYY-MM-DD>] [--due-after <YYYY-MM-DD>]
                  List todos (default: all). Filters combine with AND.
                  --sort priority orders high, then normal, then low.
                  Every --tag must match (case-insensitive). Due filters skip
                  todos that have no due date. --overdue means not done and a
                  due date before today (local calendar date).
  search <text...> [--tag <tag>]... [--due-before <YYYY-MM-DD>]
                  Case-insensitive substring match on task text. --tag and
                  --due-before combine with AND and use the same rules as list.
                  Does not change the store.
  done <id>       Mark a todo done. Id: positive integer, no leading zero.
  remove <id>     Remove a todo. Id: positive integer, no leading zero.
  edit <id> [<text...>] [--tag <tag>]... [--due <YYYY-MM-DD>]
       [--clear-tags] [--clear-due]
                  Replace the text, tags, or due date of one todo.
                  Omitted fields stay as they are. --tag replaces the whole
                  tag list. --priority sets low, normal, or high.
                  At least one change is required.
  clear-done      Remove completed todos only. Pending todos and the next id
                  stay. Ids are not reused. Takes no arguments.
  undo            Revert the last store change. Only one level is kept, in
                  <store>.bak. A second undo fails until something else is saved.
  import <csv>    Append todos from CSV (header: text,done,tags,due,priority).
                  A file without the priority column is imported as normal.
                  Assigns new ids. One bad row imports nothing.
  export          Print todos as CSV. Does not change the store.
  stats           Count todos by status, tag, and overdue.
  help            Show this help (also: -h, --help). Help takes no arguments.

Options:
  --file <path>   Use this data file (also: --file=<path>)
                  Overrides $TODO7_FILE; default: ~/.todo7.json
  --verbose       Show ids, tags, due dates, timestamps, and the store path.
                  Export keeps CSV on stdout and writes its note to stderr.
                  May appear before or after the command, before --.
  --              Stop parsing options; remaining words are text

--file may appear before or after the command, before --.
The last --file wins. Ids are positive integers and are never reused.
Exit codes: 0 success, 1 missing id or unreadable store, 2 usage error.
Example: todo7 add Ship report --tag work --due 2026-12-15`;

export function helpCommand(args: string[]): RunResult {
  if (args.length > 0) throw new UsageError("help does not take arguments.");
  return ok(USAGE);
}

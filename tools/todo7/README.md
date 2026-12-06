# todo7

A dependency-free TypeScript CLI for todos stored in a JSON file. It can add, edit, complete, and remove todos, clear completed ones, list and search them, filter by tag, track due dates, import and export CSV, and report counts. Requires Node.js 22.18 or newer. Node runs the TypeScript directly, with no install or build step.

From the repository root:

```sh
cd tools/todo7
node src/cli.ts help
```

The examples below assume you are in `tools/todo7` and `todos.json` is a new file, so ids start at 1:

```sh
node src/cli.ts --file ./todos.json add Ship report --tag work --due 2026-12-15
# Added #1: Ship report [work] due 2026-12-15
node src/cli.ts --file ./todos.json add Buy milk --tag home,errand
# Added #2: Buy milk [home, errand]
node src/cli.ts --file ./todos.json list
node src/cli.ts --file ./todos.json list --tag work
node src/cli.ts --file ./todos.json list --pending --due-before 2026-12-20
node src/cli.ts --file ./todos.json list --overdue
node src/cli.ts --file ./todos.json done 1
node src/cli.ts --file ./todos.json remove 2
```

`list` prints a table:

```text
ID  Status  Due         Tags          Task
--  ------  ----------  ------------  -----------
1   [ ]     2026-12-15  work          Ship report
2   [ ]     -           home, errand  Buy milk
```

## Commands

- `add <text...> [--tag <tag>]... [--due <YYYY-MM-DD>] [--priority <level>]` creates a pending todo. Words are joined with spaces and trimmed. `--tag` may be repeated or given as a comma-separated list (`--tag home,errand`). Tags are stored once; a later tag that matches an earlier one except for case is ignored. Omit `--due` when the todo has no due date. `--priority` is `low`, `normal`, or `high`; the default is `normal`. Text, tags, dates, and priority are checked before the file is read (see Validation).
- `search <text...> [--tag <tag>]... [--due-before <YYYY-MM-DD>]` keeps todos whose text contains the search words, compared without case sensitivity. The match is a literal substring, not a pattern. `--tag` and `--due-before` narrow those matches with the same AND rules as `list`: every tag is required, and `--due-before` is exclusive and skips todos with no due date. Words after `--` are literal search text. A search that matches nothing prints `No todos.` `search` does not create or modify the store.
- `list` shows every todo in insertion order. `--pending` and `--done` limit by status (`--all` is the default). `--tag` keeps todos that have every requested tag, compared without case sensitivity. `--priority low|normal|high` keeps one priority. `--sort priority` orders high, then normal, then low, keeping the original order inside each priority. `--due-before`, `--due-on`, and `--due-after` compare `YYYY-MM-DD` due dates; before and after are exclusive, and todos with no due date are left out. `--overdue` keeps todos that are not done and whose due date is before today in the local timezone. Filters combine with AND. A list that matches nothing prints `No todos.`
- `done <id>` marks that todo done. The id must be a positive integer with no leading zero. Tags, text, due date, and id stay as they are. Marking an already completed todo succeeds and leaves those fields unchanged.
- `remove <id>` deletes that todo. The id follows the same rules as `done`. Other todos keep their ids, and the removed id is not reused.
- `edit <id> [<text...>] [--tag <tag>]... [--due <YYYY-MM-DD>] [--priority <level>] [--clear-tags] [--clear-due]` changes the text, tags, due date, or priority of one todo. Fields you omit stay as they are, including done status and `createdAt`. `--tag` replaces the whole tag list. `--clear-tags` and `--clear-due` remove those fields. At least one change is required. `--tag` with `--clear-tags`, or `--due` with `--clear-due`, is rejected. Text, tags, dates, and priority use the same rules as `add`.
- `clear-done` deletes completed todos only. Pending todos keep their ids, order, and fields, and the next id does not change. Removed ids are not reused. It takes no arguments. When nothing is completed it does not rewrite the file.
- `undo` restores the store to the snapshot taken before the most recent save. That snapshot is one file, `<store>.bak`. Undo removes the backup, so a second undo fails until another command saves. If the last save created the store, undo deletes it. `undo` takes no arguments.
- `import <csv>` appends rows from a CSV file. The header is `text,done,tags,due,priority`. A legacy file whose header is `text,done,tags,due` is imported with priority `normal`. New ids are assigned and every row in the file is checked before the store is written. A header-only file imports nothing and does not create a missing store.
- `export` prints that same CSV to stdout. It does not create or modify the store.
- `stats` prints total, pending, done, and overdue counts, then one count per tag. Overdue uses the same rule as `list --overdue`. Tags that differ only by case are counted once per todo, under the first spelling. `stats` does not create or modify the store.
- `help`, `-h`, `--help`, or no command prints usage. `help` does not take arguments.

Put `--file` before or after the command. The last `--file` wins. A `--` stops option parsing so later words are task text, including words that start with `--`.

`--verbose` may also appear before or after the command, before `--`. It adds ids, tags, due dates, timestamps, and the store path. `export` still prints only CSV on stdout and writes `Exported N todos from <file>` to stderr. Repeating `--verbose`, or giving it a value, is a usage error.

A missing id exits 1 and does not change the file. Invalid arguments exit 2 and print `Error:` plus the usage text. A store that is not valid JSON, that does not match the schema below, or whose path is a directory exits 1 and is left untouched.

## Validation

Checks run before the store is read, so a bad argument does not hide a corrupt file and does not create or change one.

- Task text is required, cannot contain control characters, and must be at most 500 characters after trimming.
- Tags are trimmed. An empty piece (`--tag work,`), a control character, or anything other than ASCII letters, digits, underscores, and hyphens is rejected. A tag must start with a letter or digit and be at most 40 characters. `add` accepts at most 8 unique tags; repeated tags that differ only by case are stored once.
- `--due`, `--due-before`, `--due-on`, and `--due-after` must be real calendar dates in `YYYY-MM-DD` form. `2026-02-31` is an impossible date. `15-12-2026`, a time suffix, or surrounding spaces are the wrong shape. Each flag names itself in the error and quotes the value.
- `--priority` must be `low`, `normal`, or `high`. Matching ignores case and rejects extra spaces. A stored todo with no priority is read as `normal`. A stored value outside those three words is rejected.
- Ids must be positive integers with no leading zero (`0`, `01`, `-1`, and `1.5` are rejected) and no larger than the maximum safe integer. `done`, `remove`, and `edit` take one id. `clear-done` takes none.
- Unknown options, repeated single-value options, and values on boolean flags are rejected. `list` accepts only one of `--all`, `--pending`, and `--done`. Search text cannot be blank or contain control characters.
- A directory path fails with `the path is a directory, not a todo file.`
- CSV `done` must be `true` or `false`. Tags in that column use the same comma-separated rules as `--tag`. An empty `due` cell means no due date. `text` follows the same rules as `add`. Invalid CSV exits 1 and names the file and row; the store is left unchanged.

## Storage

Resolution order:

1. `--file <path>` (or `--file=<path>`)
2. `$TODO7_FILE`
3. `~/.todo7.json`

`list`, `search`, `help`, `export`, `stats`, a header-only `import`, `edit` of a missing id, and `clear-done` when nothing is completed do not create a missing file or a backup. The first successful `add`, `done`, `remove`, non-empty `import`, or `clear-done` that removes a todo creates or updates the file and any missing parent directories. Each save copies the previous file to `<store>.bak` (or records that the file was missing) and then replaces the store. `undo` puts that backup back and deletes it.

`export` of the sample todos above prints:

```text
text,done,tags,due,priority
Ship report,false,work,2026-12-15,normal
Buy milk,false,"home,errand",,normal
```

`stats` for those two pending todos, when today is on or before 2026-12-15, prints:

```text
Total: 2
Pending: 2
Done: 0
Overdue: 0
Tags:
  work: 1
  home: 1
  errand: 1
```

```json
{
  "nextId": 3,
  "todos": [
    {
      "id": 1,
      "text": "Ship report",
      "done": false,
      "tags": ["work"],
      "due": "2026-12-15",
      "priority": "high",
      "createdAt": "2026-12-06T00:00:00.000Z"
    },
    {
      "id": 2,
      "text": "Buy milk",
      "done": false,
      "tags": ["home", "errand"],
      "due": null,
      "priority": "normal",
      "createdAt": "2026-12-06T00:00:00.000Z"
    }
  ]
}
```

`due` is `YYYY-MM-DD` or `null`. `priority` is `low`, `normal`, or `high`. A todo saved before priority existed is read as `normal` and gains the field the next time the store is saved. `createdAt` is an ISO timestamp set when the todo is added.

## Tests

```sh
cd tools/todo7
npm test
```

That runs `node --test tests/*.test.ts`.

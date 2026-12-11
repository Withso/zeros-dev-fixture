import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { USAGE, run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function addRent(file: string) {
  return cli(["add", "2026-01-15", "  January rent  ", "  Expenses:Rent  ", "Assets:Cash", "1200"], file);
}

test("add stores a balanced entry in integer cents and assigns incrementing ids", () => {
  const file = tempFile();
  assert.deepEqual(addRent(file), {
    code: 0,
    stdout: "Added #1: January rent (2026-01-15, 1200.00)",
    stderr: "",
  });
  assert.equal(cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file).stdout,
    "Added #2: Coffee (2026-02-01, 3.75)");
  const data = load(file);
  assert.equal(data.nextId, 3);
  assert.deepEqual(data.entries, [
    {
      id: 1,
      date: "2026-01-15",
      description: "January rent",
      postings: [
        { account: "Expenses:Rent", debit: 120000, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 120000 },
      ],
    },
    {
      id: 2,
      date: "2026-02-01",
      description: "Coffee",
      postings: [
        { account: "Expenses:Meals", debit: 375, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 375 },
      ],
    },
  ]);
  assert.equal(readFileSync(file, "utf8"), JSON.stringify(data, null, 2) + "\n");
});

test("the flag form records a split entry in the given posting order", () => {
  const file = tempFile();
  const added = cli([
    "add",
    "--credit", "Assets:Cash", "3250.25",
    "--date=2026-03-02",
    "--description", "Payroll",
    "--debit", "Expenses:Wages", "3000",
    "--debit", "Expenses:Taxes", "450.25",
    "--credit", "Liabilities:Payable", "200",
  ], file);
  assert.deepEqual(added, {
    code: 0,
    stdout: "Added #1: Payroll (2026-03-02, 3450.25)",
    stderr: "",
  });
  assert.deepEqual(load(file).entries[0].postings.map((posting) => [posting.account, posting.debit, posting.credit]), [
    ["Assets:Cash", 0, 325025],
    ["Expenses:Wages", 300000, 0],
    ["Expenses:Taxes", 45025, 0],
    ["Liabilities:Payable", 0, 20000],
  ]);
});

test("--desc collects words until the next flag", () => {
  const file = tempFile();
  const added = cli([
    "add",
    "--date", "2026-01-15",
    "--desc", "January", "rent",
    "--debit", "Expenses:Rent", "10",
    "--credit", "Assets:Cash", "10",
  ], file);
  assert.equal(added.stdout, "Added #1: January rent (2026-01-15, 10.00)");
});

test("0.10 and 0.20 balance to 0.30", () => {
  const file = tempFile();
  cli(["add", "2026-01-01", "First", "Assets:Cash", "Equity:Opening", "0.10"], file);
  cli(["add", "2026-01-02", "Second", "Assets:Cash", "Equity:Opening", "0.20"], file);
  const balance = cli(["balance"], file);
  assert.equal(balance.code, 0);
  assert.match(balance.stdout, /Assets:Cash\s+0\.30\n/);
  assert.match(balance.stdout, /Equity:Opening\s+0\.30\n/);
  assert.doesNotMatch(balance.stdout, /0\.3000/);
  assert.deepEqual(load(file).entries.map((entry) => entry.postings[0].debit), [10, 20]);
});

test("a rejected add does not create or change the ledger", () => {
  const file = tempFile();
  const nested = join(tempFile(), "nested", "book.json");
  const rejected = [
    ["add"],
    ["add", "2026-01-15", "Rent", "A", "B"],
    ["add", "2026-02-29", "Rent", "A", "B", "10"],
    ["add", "2024-02-29", "Rent", "A", "B", "10", "extra"],
    ["add", "2026-01-15", "   ", "A", "B", "10"],
    ["add", "2026-01-15", "bad\ndesc", "A", "B", "10"],
    ["add", "2026-01-15", "Rent", "A", "B", "0"],
    ["add", "2026-01-15", "Rent", "A", "B", "1.001"],
    ["add", "2026-01-15", "Rent", "A", "B", "01"],
    ["add", "--date", "2026-01-15", "--desc", "Rent", "--debit", "A", "10", "--credit", "B", "9"],
    ["add", "--date", "2026-01-15", "--desc", "Rent", "--debit", "A", "10"],
    ["add", "--date", "2026-01-15", "--desc", "Rent", "--debit", "A"],
    ["add", "--date", "2026-01-15", "--desc", "One", "--desc", "Two", "--debit", "A", "1", "--credit", "B", "1"],
    ["add", "--desc", "Rent", "--debit", "A", "1", "--credit", "B", "1"],
    ["add", "--date", "2026-01-15", "--debit", "A", "1", "--credit", "B", "1"],
    ["add", "--date", "2026-01-15", "--desc", "Rent", "--debit=A", "1", "--credit", "B", "1"],
    ["add", "--date", "2026-01-15", "--desc", "Rent", "--debit", "A", "1", "--credit", "B", "1", "extra"],
  ];
  for (const args of rejected) {
    const res = cli(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /^Error: /);
    assert.equal(existsSync(file), false);
    assert.equal(cli(args, nested).code, 2);
    assert.equal(existsSync(dirname(nested)), false);
  }
  assert.equal(cli(["add", "2024-02-29", "Leap", "A", "B", "1"], file).code, 0);
  const before = readFileSync(file, "utf8");
  const again = cli(["add", "--date", "2026-01-16", "--desc", "Nope", "--debit", "A", "1", "--credit", "B", "2"], file);
  assert.equal(again.code, 2);
  assert.equal(again.stderr, "Error: Debits (1.00) must equal credits (2.00).");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("amounts that overflow safe integer cents are rejected before the file is written", () => {
  const file = tempFile();
  const res = cli([
    "add", "--date", "2026-01-01", "--desc", "Overflow",
    "--debit", "A", "90071992547409.91",
    "--debit", "B", "90071992547409.91",
    "--credit", "C", "90071992547409.91",
    "--credit", "D", "90071992547409.91",
  ], file);
  assert.equal(res.code, 2);
  assert.equal(res.stderr, "Error: Amount overflow.");
  assert.equal(existsSync(file), false);
});

test("balance prints a trial balance and does not create a missing file", () => {
  const file = tempFile();
  assert.deepEqual(cli(["balance"], file), { code: 0, stdout: "No entries.", stderr: "" });
  assert.equal(existsSync(file), false);
  addRent(file);
  const before = readFileSync(file, "utf8");
  const expected = [
    "Account" + " ".repeat(10) + "Debit" + " ".repeat(3) + "Credit",
    "-".repeat(13) + "  " + "-".repeat(7) + "  " + "-".repeat(7),
    "Assets:Cash" + " ".repeat(13) + "1200.00",
    "Expenses:Rent  1200.00",
    "-".repeat(13) + "  " + "-".repeat(7) + "  " + "-".repeat(7),
    "Total" + " ".repeat(10) + "1200.00" + " ".repeat(2) + "1200.00",
  ].join("\n");
  assert.deepEqual(cli(["balance"], file), { code: 0, stdout: expected, stderr: "" });
  assert.equal(readFileSync(file, "utf8"), before);
});

test("balance --as-of is inclusive and leaves later entries out", () => {
  const file = tempFile();
  cli(["add", "2026-01-01", "Opening balance", "Assets:Cash", "Equity:Opening", "5000"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], file);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);

  const full = cli(["balance"], file).stdout;
  assert.match(full, /Assets:Cash\s+4296\.75\n/);
  assert.match(full, /Expenses:Meals\s+3\.75\n/);
  assert.match(full, /Income:Services\s+500\.50\n/);
  assert.match(full, /Total\s+5500\.50\s+5500\.50$/);

  const january = cli(["balance", "--as-of=2026-01-31"], file).stdout;
  assert.match(january, /Assets:Cash\s+4300\.50\n/);
  assert.match(january, /Expenses:Rent\s+1200\.00\n/);
  assert.doesNotMatch(january, /Expenses:Meals|3\.75|4296\.75/);
  assert.match(january, /Total\s+5500\.50\s+5500\.50$/);
  assert.equal(cli(["balance", "--as-of", "2025-12-31"], file).stdout, "No entries on or before 2025-12-31.");
  assert.equal(cli(["balance", "--as-of", "2026-02-31"], file).code, 2);
  assert.equal(cli(["balance", "--as-of"], file).stderr, "Error: --as-of requires YYYY-MM-DD.");
  assert.match(cli(["balance", "--as-of", "2026-01-31", "--as-of", "2026-01-31"], file).stderr, /only be given once/);
  assert.equal(cli(["balance", "2026-01-31"], file).code, 2);
});

test("accounts are case-sensitive and a wash entry has no open balance", () => {
  const file = tempFile();
  cli(["add", "2026-01-01", "Lower", "cash", "Equity", "5"], file);
  cli(["add", "2026-01-02", "Upper", "Cash", "Equity", "10"], file);
  const stdout = cli(["balance"], file).stdout;
  const lines = stdout.split("\n");
  const accounts = lines.filter((line) => /cash|Cash|Equity/.test(line) && !line.startsWith("Account"));
  assert.deepEqual(accounts.map((line) => line.trim().split(/\s+/)[0]), ["Cash", "Equity", "cash"]);
  const wash = tempFile();
  cli(["add", "2026-01-01", "Wash", "Assets:Cash", "Assets:Cash", "10"], wash);
  assert.equal(cli(["balance"], wash).stdout, "No open balances.");
});

test("read-only commands validate arguments before reading a corrupt file", () => {
  const file = tempFile();
  writeFileSync(file, "{");
  assert.equal(cli(["export", "--month", "2026-13"], file).code, 2);
  assert.equal(readFileSync(file, "utf8"), "{");
  assert.equal(cli(["report", "2026-13"], file).code, 2);
  assert.equal(readFileSync(file, "utf8"), "{");
  const badAdd = cli(["add", "2026-01-15", "Rent", "A", "B", "1"], file);
  assert.equal(badAdd.code, 1);
  assert.match(badAdd.stderr, /Could not parse/);
  assert.equal(badAdd.stdout, "");
  assert.equal(readFileSync(file, "utf8"), "{");
  assert.equal(cli(["help"], file).code, 0);
  assert.equal(readFileSync(file, "utf8"), "{");
});

test("invalid ledger data is left untouched", () => {
  const file = tempFile();
  const raw = JSON.stringify({
    nextId: 1,
    note: "keep",
    entries: [{
      id: 1,
      date: "2026-01-01",
      description: "Open",
      memo: "extra",
      postings: [
        { account: "A", debit: 1000, credit: 0 },
        { account: "B", debit: 0, credit: 900 },
      ],
    }],
  });
  writeFileSync(file, raw);
  const res = cli(["balance"], file);
  assert.equal(res.code, 1);
  assert.match(res.stderr, /debits \(10\.00\) must equal credits \(9\.00\)/);
  assert.equal(readFileSync(file, "utf8"), raw);
});

test("the next successful save rewrites the known schema", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 1,
    note: "drop",
    entries: [{
      id: 4,
      date: "2026-01-01",
      description: "Open",
      memo: "drop",
      postings: [
        { account: "A", debit: 100, credit: 0, note: "drop" },
        { account: "B", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.equal(load(file).nextId, 5);
  assert.equal(cli(["add", "2026-01-02", "Next", "A", "B", "1"], file).stdout, "Added #5: Next (2026-01-02, 1.00)");
  const saved = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(Object.keys(saved).sort(), ["entries", "nextId"]);
  assert.equal(saved.nextId, 6);
  assert.deepEqual(saved.entries.map((item: { id: number }) => item.id), [4, 5]);
  assert.equal(saved.entries[0].memo, undefined);
  assert.deepEqual(Object.keys(saved.entries[0].postings[0]).sort(), ["account", "credit", "debit"]);
});

test("a stored nextId above the used ids is kept, and an id that cannot grow is refused", () => {
  const high = tempFile();
  writeFileSync(high, JSON.stringify({
    nextId: 10,
    entries: [{
      id: 4,
      date: "2026-01-01",
      description: "Open",
      postings: [
        { account: "A", debit: 100, credit: 0 },
        { account: "B", debit: 0, credit: 100 },
      ],
    }],
  }));
  cli(["add", "2026-01-02", "Next", "A", "B", "1"], high);
  assert.deepEqual(load(high).entries.map((entry) => entry.id), [4, 10]);
  assert.equal(load(high).nextId, 11);

  const capped = tempFile();
  const raw = JSON.stringify({ nextId: Number.MAX_SAFE_INTEGER, entries: [] }, null, 2) + "\n";
  writeFileSync(capped, raw);
  const res = cli(["add", "2026-01-01", "Too big", "A", "B", "1"], capped);
  assert.equal(res.code, 1);
  assert.match(res.stderr, /next entry id is too large/);
  assert.equal(readFileSync(capped, "utf8"), raw);
});

test("balance overflows instead of rounding a net past the safe integer limit", () => {
  const file = tempFile();
  assert.match(
    cli(["add", "2026-01-01", "Max", "A", "B", "90071992547409.91"], file).stdout,
    /90071992547409\.91/,
  );
  assert.equal(cli(["add", "2026-01-02", "Cent", "A", "B", "0.01"], file).code, 0);
  const res = cli(["balance"], file);
  assert.equal(res.code, 1);
  assert.equal(res.stdout, "");
  assert.match(res.stderr, /Amount overflow/);
  assert.equal(load(file).entries.length, 2);
});

test("help, unknown commands, and file selection", () => {
  const help = run(["help"], { env: {} });
  assert.deepEqual(help, { code: 0, stdout: USAGE, stderr: "" });
  assert.equal(run([], { env: {} }).stdout, USAGE);
  assert.equal(run(["--help"], { env: {} }).stdout, USAGE);
  assert.equal(run(["-h"], { env: {} }).stdout, USAGE);
  for (const phrase of [
    "add <date> <description> <debit-account> <credit-account> <amount>",
    "balance [--as-of <YYYY-MM-DD>]",
    "trial-balance <YYYY-MM-DD>",
    "stats [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>] [--json]",
    "account <name> [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>]",
    "reconcile <account> <statement.csv> [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>]",
    "find <text> [--account <name>] [--month <YYYY-MM>]",
    "report <YYYY-MM>",
    "close-period <YYYY-MM> [--equity <account>]",
    "export [--month <YYYY-MM>]",
    "import <file.csv|file.json>",
    "export-json [--since <YYYY-MM-DD>] [--until <YYYY-MM-DD>]",
    "audit [--json]",
    "reverse <id> [--date <YYYY-MM-DD>] [--desc <text>]",
    "recurring add <day> <description> <debit-account> <credit-account> <amount>",
    "recurring apply <YYYY-MM>",
    "budget set <account> <YYYY-MM> <amount>",
    "budget alerts [--month <YYYY-MM>]",
    "R12_LEDGER_FILE",
    "~/.r12-ledger.json",
    "two decimal places",
  ]) {
    assert.ok(help.stdout.includes(phrase), phrase);
  }
  assert.equal(run(["help", "extra"], { env: {} }).stderr, "Error: help takes no arguments.");
  assert.equal(run(["list"], { env: {} }).stderr, 'Error: Unknown command "list".');
  assert.equal(run(["--file="], { env: {} }).stderr, "Error: --file requires a path.");
  assert.equal(run(["--file"], { env: {} }).stderr, "Error: --file requires a path.");

  const home = mkdtempSync(join(tmpdir(), "r12-ledger-home-"));
  after(() => rmSync(home, { recursive: true, force: true }));
  assert.equal(
    run(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "10"], { env: {}, home }).code,
    0,
  );
  assert.equal(existsSync(join(home, ".r12-ledger.json")), true);

  const fromEnv = tempFile();
  const fromFlag = tempFile();
  run(["balance"], { env: { R12_LEDGER_FILE: fromEnv }, home: "/nope" });
  assert.equal(existsSync(fromEnv), false);
  run(["--file", fromEnv, "--file", fromFlag, "add", "2026-01-15", "Rent", "A", "B", "1"], {
    env: { R12_LEDGER_FILE: fromEnv },
    home: "/nope",
  });
  assert.equal(existsSync(fromFlag), true);
  assert.equal(existsSync(fromEnv), false);
  const equals = tempFile();
  assert.equal(run([`--file=${equals}`, "add", "2026-01-15", "Rent", "A", "B", "2"], { env: {} }).code, 0);
  assert.equal(load(equals).entries[0].postings[0].debit, 200);

  const literal = tempFile();
  assert.equal(
    run(["--file", literal, "--", "add", "2026-01-15", "--weird", "A", "B", "10"], { env: {} }).stdout,
    "Added #1: --weird (2026-01-15, 10.00)",
  );
});

test("a directory path and an empty file are handled without rewriting the empty file", () => {
  const dir = tempFile("ledger-dir");
  mkdirSync(dir);
  const res = cli(["balance"], dir);
  assert.equal(res.code, 1);
  assert.match(res.stderr, /directory, not a ledger file/);
  const empty = tempFile();
  writeFileSync(empty, "\n");
  assert.equal(cli(["balance"], empty).stdout, "No entries.");
  assert.equal(readFileSync(empty, "utf8"), "\n");
});

test("the executable prints help and records an entry", () => {
  const help = spawnSync(process.execPath, ["src/cli.ts", "help"], { cwd: root, encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.equal(help.stdout, `${USAGE}\n`);
  assert.equal(help.stderr, "");

  const unknown = spawnSync(process.execPath, ["src/cli.ts", "nope"], { cwd: root, encoding: "utf8" });
  assert.equal(unknown.status, 2);
  assert.equal(unknown.stdout, "");
  assert.match(unknown.stderr, /Unknown command "nope"/);

  const file = tempFile();
  const added = spawnSync(
    process.execPath,
    ["src/cli.ts", "--file", file, "add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(added.status, 0);
  assert.equal(added.stdout, "Added #1: January rent (2026-01-15, 1200.00)\n");
  const balance = spawnSync(process.execPath, ["src/cli.ts", "--file", file, "balance"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(balance.status, 0);
  assert.match(balance.stdout, /Expenses:Rent {2}1200\.00\n/);
  assert.match(balance.stdout, /Total {10}1200\.00 {2}1200\.00\n/);

  const exported = spawnSync(process.execPath, ["src/cli.ts", "--file", file, "export"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(exported.status, 0);
  assert.match(exported.stdout, /^id,date,description,account,debit,credit\n/);
  assert.match(exported.stdout, /1,2026-01-15,January rent,Expenses:Rent,1200\.00,0\.00\n/);
});

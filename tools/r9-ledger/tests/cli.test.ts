import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { USAGE, run } from "../src/cli.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("add stores a balanced entry in integer cents", () => {
  const file = tempFile();
  assert.equal(
    cli(["add", "2026-01-15", "  January rent  ", "Expenses:Rent", "Assets:Cash", "1200"], file).stdout,
    "Added #1: January rent (2026-01-15, 1200.00)",
  );
  assert.deepEqual(load(file).entries[0].postings, [
    { account: "Expenses:Rent", debit: 120000, credit: 0 },
    { account: "Assets:Cash", debit: 0, credit: 120000 },
  ]);
  assert.equal(load(file).nextId, 2);
});

test("the flag form records a split entry in the given order", () => {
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
  assert.equal(added.stdout, "Added #1: Payroll (2026-03-02, 3450.25)");
  assert.deepEqual(load(file).entries[0].postings.map((posting) => [posting.account, posting.debit, posting.credit]), [
    ["Assets:Cash", 0, 325025],
    ["Expenses:Wages", 300000, 0],
    ["Expenses:Taxes", 45025, 0],
    ["Liabilities:Payable", 0, 20000],
  ]);
});

test("0.10 and 0.20 balance to 0.30", () => {
  const file = tempFile();
  cli(["add", "2026-01-01", "First", "Assets:Cash", "Equity:Opening", "0.10"], file);
  cli(["add", "2026-01-02", "Second", "Assets:Cash", "Equity:Opening", "0.20"], file);
  const balance = cli(["balance"], file);
  assert.match(balance.stdout, /Assets:Cash\s+0\.30\n/);
  assert.match(balance.stdout, /Equity:Opening\s+0\.30\n/);
  assert.doesNotMatch(balance.stdout, /0\.3000/);
  assert.deepEqual(load(file).entries.map((entry) => entry.postings[0].debit), [10, 20]);
});

test("a rejected add does not create or change the ledger", () => {
  const file = tempFile();
  for (const args of [
    ["add"],
    ["add", "2026-02-29", "Rent", "A", "B", "10"],
    ["add", "2026-01-15", "Rent", "A", "B", "0"],
    ["add", "--date", "2026-01-15", "--desc", "Rent", "--debit", "A", "10", "--credit", "B", "9"],
    ["add", "--date", "2026-01-15", "--desc", "Rent", "--debit", "A", "10"],
  ]) {
    const res = cli(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.equal(existsSync(file), false);
  }
  cli(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  const before = readFileSync(file, "utf8");
  const again = cli(["add", "--date", "2026-01-16", "--desc", "Nope", "--debit", "A", "1", "--credit", "B", "2"], file);
  assert.equal(again.stderr, "Error: Debits (1.00) must equal credits (2.00).");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("balance is a trial balance and does not create a missing file", () => {
  const file = tempFile();
  assert.deepEqual(cli(["balance"], file), { code: 0, stdout: "No entries.", stderr: "" });
  assert.equal(existsSync(file), false);
  cli(["add", "2026-01-01", "Opening balance", "Assets:Cash", "Equity:Opening", "5000"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["add", "2026-01-31", "Consulting", "Assets:Cash", "Income:Services", "500.50"], file);
  cli(["add", "2026-02-01", "Coffee", "Expenses:Meals", "Assets:Cash", "3.75"], file);
  const full = cli(["balance"], file).stdout;
  assert.match(full, /Assets:Cash\s+4296\.75\n/);
  assert.match(full, /Expenses:Meals\s+3\.75\n/);
  assert.match(full, /Total\s+5500\.50\s+5500\.50$/);
  const january = cli(["balance", "--as-of=2026-01-31"], file).stdout;
  assert.match(january, /Assets:Cash\s+4300\.50\n/);
  assert.doesNotMatch(january, /Expenses:Meals|3\.75|4296\.75/);
  assert.equal(cli(["balance", "--as-of", "2025-12-31"], file).stdout, "No entries on or before 2025-12-31.");
  assert.equal(cli(["balance", "--as-of", "2026-02-31"], file).code, 2);
});

test("accounts are case-sensitive and a wash entry has no open balance", () => {
  const file = tempFile();
  cli(["add", "2026-01-01", "Lower", "cash", "Equity", "5"], file);
  cli(["add", "2026-01-02", "Upper", "Cash", "Equity", "10"], file);
  const accounts = cli(["balance"], file).stdout.split("\n")
    .filter((line) => /cash|Cash|Equity/.test(line) && !line.startsWith("Account"))
    .map((line) => line.trim().split(/\s+/)[0]);
  assert.deepEqual(accounts, ["Cash", "Equity", "cash"]);
  const wash = tempFile();
  cli(["add", "2026-01-01", "Wash", "Assets:Cash", "Assets:Cash", "10"], wash);
  assert.equal(cli(["balance"], wash).stdout, "No open balances.");
});

test("help, unknown commands, and file selection", () => {
  assert.deepEqual(run(["help"], { env: {} }), { code: 0, stdout: USAGE, stderr: "" });
  assert.match(USAGE, /R9_LEDGER_FILE/);
  assert.match(USAGE, /~\/\.r9-ledger\.json/);
  assert.equal(run(["list"], { env: {} }).stderr, 'Error: Unknown command "list".');
  assert.equal(run(["--file="], { env: {} }).stderr, "Error: --file requires a path.");

  const home = mkdtempSync(join(tmpdir(), "r9-ledger-home-"));
  after(() => rmSync(home, { recursive: true, force: true }));
  assert.equal(run(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "10"], { env: {}, home }).code, 0);
  assert.equal(existsSync(join(home, ".r9-ledger.json")), true);

  const fromEnv = tempFile();
  const fromFlag = tempFile();
  run(["--file", fromEnv, "--file", fromFlag, "add", "2026-01-15", "Rent", "A", "B", "1"], {
    env: { R9_LEDGER_FILE: fromEnv },
    home: "/nope",
  });
  assert.equal(existsSync(fromFlag), true);
  assert.equal(existsSync(fromEnv), false);
});

test("the executable prints help and records an entry", () => {
  const help = spawnSync(process.execPath, ["src/cli.ts", "help"], { cwd: root, encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.equal(help.stdout, `${USAGE}\n`);
  const file = tempFile();
  const added = spawnSync(
    process.execPath,
    ["src/cli.ts", "--file", file, "add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "1200"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(added.status, 0);
  assert.equal(added.stdout, "Added #1: January rent (2026-01-15, 1200.00)\n");
});

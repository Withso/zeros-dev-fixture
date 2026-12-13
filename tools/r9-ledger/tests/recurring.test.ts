import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { occurrences } from "../src/recurring.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

const rentPostings = [
  { account: "Expenses:Rent", debit: 120000, credit: 0 },
  { account: "Assets:Cash", debit: 0, credit: 120000 },
];

test("monthly occurrences clamp short months and weekly occurrences step by seven days", () => {
  assert.deepEqual(
    occurrences({ frequency: "monthly", start: "2026-01-31" }, "2026-03-15"),
    ["2026-01-31", "2026-02-28"],
  );
  assert.deepEqual(
    occurrences({ frequency: "monthly", start: "2024-01-31" }, "2024-03-01"),
    ["2024-01-31", "2024-02-29"],
  );
  assert.deepEqual(
    occurrences({ frequency: "weekly", start: "2026-01-05" }, "2026-01-20"),
    ["2026-01-05", "2026-01-12", "2026-01-19"],
  );
  assert.deepEqual(occurrences({ frequency: "weekly", start: "2026-02-01" }, "2026-01-15"), []);
});

test("add stores a template without posting a journal entry", () => {
  const file = tempFile();
  assert.equal(
    cli(["recurring", "add", "monthly", "2026-01-31", "  Rent  ", "Expenses:Rent", "Assets:Cash", "1200"], file).stdout,
    "Added recurring #1: Rent (monthly from 2026-01-31, 1200.00)",
  );
  assert.deepEqual(load(file), {
    nextId: 1,
    entries: [],
    recurring: [{ id: 1, frequency: "monthly", start: "2026-01-31", description: "Rent", postings: rentPostings }],
    nextRecurringId: 2,
  });
  assert.match(cli(["recurring"], file).stdout, /1\s+monthly\s+2026-01-31\s+1200\.00\s+Rent/);
});

test("apply posts each due occurrence through the date and is idempotent", () => {
  const file = tempFile();
  cli(["recurring", "add", "monthly", "2026-01-31", "Rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["recurring", "add", "weekly", "2026-01-05", "Allowance", "Assets:Cash", "Income:Gift", "20"], file);
  const first = cli(["recurring", "apply", "2026-02-10"], file);
  assert.equal(first.stdout, [
    "Applied #1 from recurring #2: Allowance (2026-01-05, 20.00)",
    "Applied #2 from recurring #2: Allowance (2026-01-12, 20.00)",
    "Applied #3 from recurring #2: Allowance (2026-01-19, 20.00)",
    "Applied #4 from recurring #2: Allowance (2026-01-26, 20.00)",
    "Applied #5 from recurring #1: Rent (2026-01-31, 1200.00)",
    "Applied #6 from recurring #2: Allowance (2026-02-02, 20.00)",
    "Applied #7 from recurring #2: Allowance (2026-02-09, 20.00)",
  ].join("\n"));
  assert.deepEqual(load(file).entries.map((entry) => [entry.date, entry.recurringId]), [
    ["2026-01-05", 2],
    ["2026-01-12", 2],
    ["2026-01-19", 2],
    ["2026-01-26", 2],
    ["2026-01-31", 1],
    ["2026-02-02", 2],
    ["2026-02-09", 2],
  ]);
  const before = readFileSync(file, "utf8");
  const again = cli(["recurring", "apply", "--until", "2026-02-10"], file);
  assert.match(again.stdout, /Skipped recurring #1 on 2026-01-31: already applied\./);
  assert.match(again.stdout, /Skipped recurring #2 on 2026-02-09: already applied\./);
  assert.doesNotMatch(again.stdout, /Applied #/);
  assert.equal(readFileSync(file, "utf8"), before);

  const later = cli(["recurring", "apply", "2026-02-28"], file).stdout;
  assert.match(later, /Applied #8 from recurring #2: Allowance \(2026-02-16, 20\.00\)/);
  assert.match(later, /Applied #10 from recurring #1: Rent \(2026-02-28, 1200\.00\)/);
  assert.doesNotMatch(later, /Applied #\d+ from recurring #1: Rent \(2026-01-31/);
});

test("the flag form stores split postings, and a manual entry does not block apply", () => {
  const file = tempFile();
  const added = cli([
    "recurring", "add",
    "--every", "monthly",
    "--start=2026-03-01",
    "--desc", "Payroll",
    "--debit", "Expenses:Wages", "3000",
    "--credit", "Assets:Cash", "3000",
  ], file);
  assert.equal(added.stdout, "Added recurring #1: Payroll (monthly from 2026-03-01, 3000.00)");
  cli(["add", "2026-03-01", "Payroll", "Expenses:Wages", "Assets:Cash", "3000"], file);
  const applied = cli(["recurring", "apply", "2026-03-01"], file);
  assert.equal(applied.stdout, "Applied #2 from recurring #1: Payroll (2026-03-01, 3000.00)");
  assert.equal(load(file).entries[1].recurringId, 1);
});

test("remove keeps posted entries and does not reuse the recurring id", () => {
  const file = tempFile();
  cli(["recurring", "add", "weekly", "2026-04-01", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  cli(["recurring", "apply", "2026-04-01"], file);
  assert.equal(cli(["recurring", "remove", "1"], file).stdout, "Removed recurring #1: Rent.");
  const data = load(file);
  assert.equal(data.recurring, undefined);
  assert.equal(data.nextRecurringId, 2);
  assert.equal(data.entries[0].recurringId, 1);
  assert.equal(
    cli(["recurring", "add", "weekly", "2026-05-01", "Internet", "Expenses:Internet", "Assets:Cash", "4"], file).stdout,
    "Added recurring #2: Internet (weekly from 2026-05-01, 4.00)",
  );
});

test("apply follows budget alerts for a posted occurrence", () => {
  const file = tempFile();
  cli(["budget", "set", "Expenses:Rent", "2026-01", "50"], file);
  cli(["recurring", "add", "monthly", "2026-01-01", "Rent", "Expenses:Rent", "Assets:Cash", "80"], file);
  assert.equal(cli(["recurring", "apply", "2026-01-01"], file).stdout, [
    "Applied #1 from recurring #1: Rent (2026-01-01, 80.00)",
    "Alert: Expenses:Rent is over budget for 2026-01 (spent 80.00, limit 50.00).",
  ].join("\n"));
});

test("rejected recurring commands leave the file untouched", () => {
  const missing = tempFile();
  assert.equal(cli(["recurring"], missing).stdout, "No recurring entries.");
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  cli(["recurring", "add", "monthly", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  const before = readFileSync(file, "utf8");
  assert.equal(cli(["recurring", "apply", "2026-01-01"], file).stdout, "No recurring entries to apply through 2026-01-01.");
  assert.equal(readFileSync(file, "utf8"), before);
  for (const args of [
    ["recurring", "add"],
    ["recurring", "add", "yearly", "2026-01-15", "Rent", "A", "B", "10"],
    ["recurring", "add", "monthly", "2026-02-31", "Rent", "A", "B", "10"],
    ["recurring", "add", "monthly", "2026-01-15", "---", "A", "B", "10"],
    ["recurring", "remove"],
    ["recurring", "remove", "0"],
    ["recurring", "apply"],
    ["recurring", "apply", "2026-13-01"],
    ["recurring", "nope"],
    ["recurring", "list", "extra"],
  ]) {
    const res = cli(args, file);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.equal(readFileSync(file, "utf8"), before);
  }
  const absent = cli(["recurring", "remove", "9"], file);
  assert.equal(absent.code, 1);
  assert.equal(absent.stderr, "Error: No recurring entry with id 9.");
  assert.equal(readFileSync(file, "utf8"), before);
});

test("load rejects a broken template or recurring id", () => {
  const bad = tempFile();
  writeFileSync(bad, JSON.stringify({
    nextId: 1,
    entries: [],
    recurring: [{ id: 1, frequency: "daily", start: "2026-01-01", description: "Rent", postings: rentPostings }],
  }));
  assert.throws(() => load(bad), /frequency must be monthly or weekly/);

  const link = tempFile();
  writeFileSync(link, JSON.stringify({
    nextId: 2,
    entries: [{
      id: 1,
      date: "2026-01-01",
      description: "Rent",
      postings: rentPostings,
      recurringId: 0,
    }],
  }));
  assert.throws(() => load(link), /recurringId must be a positive integer/);
});

test("help lists recurring apply", () => {
  assert.match(USAGE, /recurring apply <YYYY-MM-DD>/);
});

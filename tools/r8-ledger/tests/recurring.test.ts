import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { recurringDate } from "../src/recurring.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

const rentPostings = [
  { account: "Expenses:Rent", debit: 120000, credit: 0 },
  { account: "Assets:Cash", debit: 0, credit: 120000 },
];

test("recurring dates clamp to the last real day of the month", () => {
  assert.equal(recurringDate("2026-01", 31), "2026-01-31");
  assert.equal(recurringDate("2026-04", 31), "2026-04-30");
  assert.equal(recurringDate("2026-02", 31), "2026-02-28");
  assert.equal(recurringDate("2024-02", 31), "2024-02-29");
  assert.equal(recurringDate("2026-02", 1), "2026-02-01");
});

test("add stores a recurring template without posting a journal entry", () => {
  const file = tempFile();
  assert.equal(
    cli(["recurring", "add", "1", "  Monthly rent  ", "Expenses:Rent", "Assets:Cash", "1200"], file).stdout,
    "Added recurring #1: Monthly rent (day 1, 1200.00)",
  );
  assert.deepEqual(load(file), {
    nextId: 1,
    entries: [],
    recurring: [{ id: 1, day: 1, description: "Monthly rent", postings: rentPostings }],
    nextRecurringId: 2,
  });
  assert.match(cli(["recurring", "list"], file).stdout, /1\s+1\s+1200\.00\s+Monthly rent/);
});

test("the flag form stores split postings in the given order", () => {
  const file = tempFile();
  const added = cli([
    "recurring", "add",
    "--day=15",
    "--desc", "Payroll",
    "--debit", "Expenses:Wages", "3000",
    "--debit", "Expenses:Taxes", "450.25",
    "--credit", "Assets:Cash", "3450.25",
  ], file);
  assert.equal(added.stdout, "Added recurring #1: Payroll (day 15, 3450.25)");
  assert.deepEqual(
    load(file).recurring?.[0].postings.map((posting) => [posting.account, posting.debit, posting.credit]),
    [
      ["Expenses:Wages", 300000, 0],
      ["Expenses:Taxes", 45025, 0],
      ["Assets:Cash", 0, 345025],
    ],
  );
});

test("apply posts each template once and clamps short months", () => {
  const file = tempFile();
  cli(["recurring", "add", "31", "Rent", "Expenses:Rent", "Assets:Cash", "1200"], file);
  cli(["recurring", "add", "1", "Allowance", "Assets:Cash", "Income:Gift", "20"], file);
  const january = cli(["recurring", "apply", "2026-01"], file);
  assert.equal(january.stdout, [
    "Applied #1 from recurring #1: Rent (2026-01-31, 1200.00)",
    "Applied #2 from recurring #2: Allowance (2026-01-01, 20.00)",
  ].join("\n"));
  assert.deepEqual(load(file).entries.map((entry) => [entry.id, entry.date, entry.recurringId]), [
    [1, "2026-01-31", 1],
    [2, "2026-01-01", 2],
  ]);
  const before = readFileSync(file, "utf8");
  assert.equal(cli(["recurring", "apply", "2026-01"], file).stdout, [
    "Skipped recurring #1: already applied for 2026-01.",
    "Skipped recurring #2: already applied for 2026-01.",
  ].join("\n"));
  assert.equal(readFileSync(file, "utf8"), before);

  assert.equal(
    cli(["recurring", "apply", "2026-02"], file).stdout,
    [
      "Applied #3 from recurring #1: Rent (2026-02-28, 1200.00)",
      "Applied #4 from recurring #2: Allowance (2026-02-01, 20.00)",
    ].join("\n"),
  );
  assert.equal(
    cli(["recurring", "apply", "2024-02"], file).stdout.split("\n")[0],
    "Applied #5 from recurring #1: Rent (2024-02-29, 1200.00)",
  );
});

test("remove keeps posted entries and does not reuse the recurring id", () => {
  const file = tempFile();
  cli(["recurring", "add", "1", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  cli(["recurring", "apply", "2026-03"], file);
  assert.equal(cli(["recurring", "remove", "1"], file).stdout, "Removed recurring #1: Rent.");
  const data = load(file);
  assert.equal(data.recurring, undefined);
  assert.equal(data.nextRecurringId, 2);
  assert.equal(data.entries.length, 1);
  assert.equal(data.entries[0].recurringId, 1);
  assert.equal(cli(["recurring", "add", "2", "Internet", "Expenses:Internet", "Assets:Cash", "4"], file).stdout,
    "Added recurring #2: Internet (day 2, 4.00)");
});

test("apply follows budget alerts for the posted entry", () => {
  const file = tempFile();
  cli(["budget", "set", "Expenses:Rent", "2026-01", "50"], file);
  cli(["recurring", "add", "1", "Rent", "Expenses:Rent", "Assets:Cash", "80"], file);
  assert.equal(cli(["recurring", "apply", "2026-01"], file).stdout, [
    "Applied #1 from recurring #1: Rent (2026-01-01, 80.00)",
    "Alert: Expenses:Rent is over budget for 2026-01 (spent 80.00, limit 50.00).",
  ].join("\n"));
});

test("rejected recurring commands leave the file untouched", () => {
  const missing = tempFile();
  assert.equal(cli(["recurring"], missing).stdout, "No recurring entries.");
  assert.equal(cli(["recurring", "apply", "2026-01"], missing).stdout, "No recurring entries.");
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  cli(["recurring", "add", "1", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  const before = readFileSync(file, "utf8");
  for (const args of [
    ["recurring", "add"],
    ["recurring", "add", "0", "Rent", "A", "B", "10"],
    ["recurring", "add", "32", "Rent", "A", "B", "10"],
    ["recurring", "add", "01", "Rent", "A", "B", "10"],
    ["recurring", "add", "1", "Rent", "A", "B", "0"],
    ["recurring", "add", "--day", "1", "--debit", "A", "1", "--credit", "B", "1"],
    ["recurring", "remove"],
    ["recurring", "remove", "0"],
    ["recurring", "apply"],
    ["recurring", "apply", "2026-13"],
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

test("load rejects a broken recurring template or recurring id", () => {
  const badDay = tempFile();
  writeFileSync(badDay, JSON.stringify({
    nextId: 1,
    entries: [],
    recurring: [{ id: 1, day: 32, description: "Rent", postings: rentPostings }],
  }));
  assert.throws(() => load(badDay), /day must be an integer from 1 to 31/);

  const duplicate = tempFile();
  writeFileSync(duplicate, JSON.stringify({
    nextId: 1,
    entries: [],
    recurring: [
      { id: 1, day: 1, description: "Rent", postings: rentPostings },
      { id: 1, day: 2, description: "Other", postings: rentPostings },
    ],
  }));
  assert.throws(() => load(duplicate), /duplicate recurring id 1/);

  const badLink = tempFile();
  writeFileSync(badLink, JSON.stringify({
    nextId: 2,
    entries: [{
      id: 1,
      date: "2026-01-01",
      description: "Rent",
      postings: rentPostings,
      recurringId: 0,
    }],
  }));
  assert.throws(() => load(badLink), /recurringId must be a positive integer/);
});

test("help lists recurring apply", () => {
  assert.match(USAGE, /recurring apply <YYYY-MM>/);
});

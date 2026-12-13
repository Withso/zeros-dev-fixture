import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { recurringDate } from "../src/recurring.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

test("recurringDate clamps the day to the last real day of the month", () => {
  assert.equal(recurringDate("2026-01", 1), "2026-01-01");
  assert.equal(recurringDate("2026-01", 31), "2026-01-31");
  assert.equal(recurringDate("2026-04", 31), "2026-04-30");
  assert.equal(recurringDate("2026-02", 31), "2026-02-28");
  assert.equal(recurringDate("2024-02", 31), "2024-02-29");
  assert.equal(recurringDate("0099-02", 31), "0099-02-28");
});

test("recurring add stores a template without posting a journal entry", () => {
  const file = tempFile();
  const added = cli(["recurring", "add", "1", "  Monthly rent  ", " Expenses:Rent ", "Assets:Cash", "1200"], file);
  assert.deepEqual(added, {
    code: 0,
    stdout: "Added recurring #1: Monthly rent (day 1, 1200.00)",
    stderr: "",
  });
  const data = load(file);
  assert.equal(data.nextId, 1);
  assert.deepEqual(data.entries, []);
  assert.equal(data.nextRecurringId, 2);
  assert.deepEqual(data.recurring, [{
    id: 1,
    day: 1,
    description: "Monthly rent",
    postings: [
      { account: "Expenses:Rent", debit: 120000, credit: 0 },
      { account: "Assets:Cash", debit: 0, credit: 120000 },
    ],
  }]);
  assert.match(cli(["recurring"], file).stdout, /1\s+1\s+1200\.00\s+Monthly rent/);
  assert.equal(cli(["balance"], file).stdout, "No entries.");
});

test("the flag form stores postings in the given order", () => {
  const file = tempFile();
  const added = cli([
    "recurring", "add",
    "--credit", "Assets:Cash", "3250.25",
    "--day=1",
    "--description", "Payroll",
    "--debit", "Expenses:Wages", "3000",
    "--debit", "Expenses:Taxes", "450.25",
    "--credit", "Liabilities:Payable", "200",
  ], file);
  assert.equal(added.stdout, "Added recurring #1: Payroll (day 1, 3450.25)");
  assert.deepEqual(load(file).recurring?.[0].postings.map((posting) => posting.account), [
    "Assets:Cash",
    "Expenses:Wages",
    "Expenses:Taxes",
    "Liabilities:Payable",
  ]);
});

test("apply posts once per month and clamps short months", () => {
  const file = tempFile();
  cli(["recurring", "add", "31", "Month end", "Expenses:Rent", "Assets:Cash", "10"], file);
  assert.equal(
    cli(["recurring", "apply", "2024-02"], file).stdout,
    "Applied #1 from recurring #1: Month end (2024-02-29, 10.00)",
  );
  assert.equal(
    cli(["recurring", "apply", "2026-02"], file).stdout,
    "Applied #2 from recurring #1: Month end (2026-02-28, 10.00)",
  );
  assert.equal(
    cli(["recurring", "apply", "2026-04"], file).stdout,
    "Applied #3 from recurring #1: Month end (2026-04-30, 10.00)",
  );
  const before = readFileSync(file, "utf8");
  assert.equal(
    cli(["recurring", "apply", "2026-02"], file).stdout,
    "Skipped recurring #1: already applied for 2026-02.",
  );
  assert.equal(readFileSync(file, "utf8"), before);
  assert.match(cli(["balance"], file).stdout, /Total\s+30\.00\s+30\.00$/);
  assert.equal(load(file).entries[1].recurringId, 1);
  assert.equal(load(file).entries[1].date, "2026-02-28");
});

test("apply posts templates in stored order and a journal add keeps them", () => {
  const file = tempFile();
  cli(["recurring", "add", "1", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  cli(["recurring", "add", "15", "Payroll", "Expenses:Wages", "Assets:Cash", "20"], file);
  const applied = cli(["recurring", "apply", "2026-03"], file);
  assert.equal(applied.stdout, [
    "Applied #1 from recurring #1: Rent (2026-03-01, 10.00)",
    "Applied #2 from recurring #2: Payroll (2026-03-15, 20.00)",
  ].join("\n"));
  cli(["add", "2026-03-20", "Coffee", "Expenses:Meals", "Assets:Cash", "3"], file);
  const data = load(file);
  assert.equal(data.nextId, 4);
  assert.equal(data.nextRecurringId, 3);
  assert.equal(data.recurring?.length, 2);
  assert.deepEqual(data.entries.map((entry) => entry.description), ["Rent", "Payroll", "Coffee"]);
});

test("removing a template keeps posted entries and does not reuse the id", () => {
  const file = tempFile();
  cli(["recurring", "add", "1", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  cli(["recurring", "apply", "2026-01"], file);
  assert.equal(cli(["recurring", "remove", "1"], file).stdout, "Removed recurring #1: Rent.");
  assert.equal(cli(["recurring", "list"], file).stdout, "No recurring entries.");
  const data = load(file);
  assert.equal(data.recurring, undefined);
  assert.equal(data.nextRecurringId, 2);
  assert.equal(data.entries.length, 1);
  assert.equal(data.entries[0].recurringId, 1);
  assert.equal(cli(["recurring", "add", "2", "Power", "Expenses:Utilities", "Assets:Cash", "5"], file).stdout,
    "Added recurring #2: Power (day 2, 5.00)");
  assert.equal(load(file).recurring?.[0].id, 2);
});

test("a missing ledger lists nothing and rejected commands do not create or change a file", () => {
  const missing = tempFile();
  assert.equal(cli(["recurring"], missing).stdout, "No recurring entries.");
  assert.equal(cli(["recurring", "apply", "2026-01"], missing).stdout, "No recurring entries.");
  assert.equal(existsSync(missing), false);

  const file = tempFile();
  cli(["recurring", "add", "1", "Rent", "Expenses:Rent", "Assets:Cash", "10"], file);
  const before = readFileSync(file, "utf8");
  const missingId = cli(["recurring", "remove", "9"], file);
  assert.equal(missingId.code, 1);
  assert.equal(missingId.stderr, "Error: No recurring entry with id 9.");
  assert.equal(readFileSync(file, "utf8"), before);

  const corrupt = tempFile();
  writeFileSync(corrupt, "{");
  for (const args of [
    ["recurring", "add"],
    ["recurring", "add", "0", "Rent", "A", "B", "10"],
    ["recurring", "add", "32", "Rent", "A", "B", "10"],
    ["recurring", "add", "1", "Rent", "A", "B", "0"],
    ["recurring", "add", "--day", "1", "--desc", "Rent", "--debit", "A", "10", "--credit", "B", "9"],
    ["recurring", "list", "extra"],
    ["recurring", "apply"],
    ["recurring", "apply", "2026-13"],
    ["recurring", "remove"],
    ["recurring", "nope"],
  ]) {
    const res = cli(args, corrupt);
    assert.equal(res.code, 2, args.join(" "));
    assert.equal(res.stdout, "");
    assert.match(res.stderr, /^Error: /);
    assert.equal(readFileSync(corrupt, "utf8"), "{");
  }
});

test("load rejects a recurring template that breaks the schema", () => {
  const file = tempFile();
  writeFileSync(file, JSON.stringify({
    nextId: 1,
    recurring: [{
      id: 1,
      day: 32,
      description: "Rent",
      postings: [
        { account: "Expenses:Rent", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }],
    entries: [],
  }));
  assert.throws(() => load(file), /day must be an integer from 1 to 31/);

  const duplicate = tempFile();
  const template = {
    id: 1,
    day: 1,
    description: "Rent",
    postings: [
      { account: "Expenses:Rent", debit: 100, credit: 0 },
      { account: "Assets:Cash", debit: 0, credit: 100 },
    ],
  };
  writeFileSync(duplicate, JSON.stringify({ nextId: 1, entries: [], recurring: [template, template] }));
  assert.throws(() => load(duplicate), /duplicate recurring id 1/);

  const low = tempFile();
  writeFileSync(low, JSON.stringify({ nextId: 1, nextRecurringId: 1, entries: [], recurring: [{ ...template, id: 4 }] }));
  assert.equal(load(low).nextRecurringId, 5);
});

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { USAGE } from "../src/cli.ts";
import { postingsInBase, type RateTable } from "../src/currency.ts";
import { load } from "../src/store.ts";
import { cli, tempFile } from "./helpers.ts";

function ratesFile(body: unknown, name = "rates.json"): string {
  const file = tempFile(name);
  writeFileSync(file, JSON.stringify(body));
  return file;
}

const usdEur = {
  base: "USD",
  rates: { EUR: "1.08" },
};

test("add stores a per-entry currency without changing the cents", () => {
  const file = tempFile("ledger.json");
  const added = cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "10", "--currency", "EUR"], file);
  assert.equal(added.stdout, "Added #1: January rent (2026-01-15, 10.00 EUR)");
  assert.equal(load(file).entries[0].currency, "EUR");
  assert.equal(load(file).entries[0].postings[0].debit, 1000);
  const flagged = tempFile("flag.json");
  assert.equal(
    cli(["add", "--date", "2026-01-02", "--desc", "Fee", "--debit", "Expenses:Fees", "1.50", "--credit", "Assets:Cash", "1.50", "--currency=USD"], flagged).code,
    0,
  );
  assert.equal(load(flagged).entries[0].currency, "USD");
  const rejected = cli(["add", "2026-01-15", "Rent", "Expenses:Rent", "Assets:Cash", "10", "--currency", "usd"], tempFile("bad.json"));
  assert.equal(rejected.code, 2);
  assert.match(rejected.stderr, /Invalid currency "usd"/);
});

test("balance and report convert foreign entries to the base currency", () => {
  const file = tempFile("ledger.json");
  cli(["add", "2026-01-01", "Opening", "Assets:Cash", "Equity:Opening", "50"], file);
  cli(["add", "2026-01-15", "January rent", "Expenses:Rent", "Assets:Cash", "10", "--currency", "EUR"], file);
  const rates = ratesFile(usdEur);
  const bare = cli(["balance"], file);
  assert.equal(bare.code, 1);
  assert.match(bare.stderr, /Entry #2 is in EUR\. Pass --rates/);
  const balance = cli(["balance", "--rates", rates], file);
  assert.equal(balance.code, 0, balance.stderr);
  assert.match(balance.stdout, /^Balance in USD\n/);
  assert.match(balance.stdout, /Assets:Cash\s+39\.20/);
  assert.match(balance.stdout, /Expenses:Rent\s+10\.80/);
  assert.match(balance.stdout, /Equity:Opening\s+50\.00/);
  assert.match(balance.stdout, /Total\s+50\.00\s+50\.00/);
  const report = cli(["report", "2026-01", "--rates", rates], file);
  assert.match(report.stdout, /^Month 2026-01 in USD \(2 entries\)/);
  assert.match(report.stdout, /January rent\s+Expenses:Rent\s+10\.80/);
  assert.match(report.stdout, /January rent\s+Assets:Cash\s+10\.80/);
  assert.match(report.stdout, /Opening\s+Assets:Cash\s+50\.00/);
  assert.equal(readFileSync(file, "utf8").includes("\"currency\": \"EUR\""), true);
});

test("conversion keeps a split entry balanced after rounding", () => {
  const rates: RateTable = {
    base: "USD",
    rates: new Map([["EUR", { numerator: 1333, scale: 1000 }]]),
  };
  const postings = postingsInBase({
    id: 1,
    date: "2026-01-01",
    description: "Split",
    currency: "EUR",
    postings: [
      { account: "Expenses:A", debit: 1, credit: 0 },
      { account: "Expenses:B", debit: 1, credit: 0 },
      { account: "Assets:Cash", debit: 0, credit: 2 },
    ],
  }, rates);
  const debit = postings.reduce((sum, posting) => sum + posting.debit, 0);
  const credit = postings.reduce((sum, posting) => sum + posting.credit, 0);
  assert.equal(debit, credit);
  assert.deepEqual(postings.map((posting) => posting.debit || posting.credit), [1, 2, 3]);
});

test("a missing rate, a bad rates file, and an unknown currency are rejected", () => {
  const file = tempFile("ledger.json");
  cli(["add", "2026-02-01", "Tickets", "Expenses:Travel", "Assets:Cash", "8", "--currency", "GBP"], file);
  const missing = cli(["balance", "--rates", tempFile("absent.json")], file);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /file not found/);
  const empty = ratesFile({ base: "USD", rates: {} });
  const noRate = cli(["report", "--rates", empty, "2026-02"], file);
  assert.equal(noRate.code, 1);
  assert.equal(noRate.stderr, "Error: No exchange rate for GBP.");
  const zero = ratesFile({ base: "USD", rates: { GBP: "0" } });
  assert.match(cli(["balance", "--rates", zero], file).stderr, /rate for GBP must be a positive number/);
  writeFileSync(file, JSON.stringify({
    nextId: 2,
    entries: [{
      id: 1,
      date: "2026-01-01",
      description: "Rent",
      currency: "eur",
      postings: [
        { account: "Expenses:Rent", debit: 100, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 100 },
      ],
    }],
  }));
  assert.throws(() => load(file), /currency must be a three-letter code/);
});

test("recurring entries keep their currency and close-period carries the base amount", () => {
  const file = tempFile("ledger.json");
  const rates = ratesFile({ base: "USD", rates: { EUR: "1.25" } });
  assert.equal(
    cli(["recurring", "add", "monthly", "2026-01-31", "Rent", "Expenses:Rent", "Assets:Cash", "10", "--currency", "EUR"], file).stdout,
    "Added recurring #1: Rent (monthly from 2026-01-31, 10.00 EUR)",
  );
  const applied = cli(["recurring", "apply", "2026-01-31"], file);
  assert.match(applied.stdout, /Applied #1 from recurring #1: Rent \(2026-01-31, 10\.00 EUR\)/);
  assert.equal(load(file).entries[0].currency, "EUR");
  const before = readFileSync(file, "utf8");
  const refused = cli(["close-period", "2026-01"], file);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /Entry #1 is in EUR/);
  assert.equal(readFileSync(file, "utf8"), before);
  const closed = cli(["close-period", "2026-01", "--rates", rates], file);
  assert.equal(closed.code, 0, closed.stderr);
  assert.match(closed.stdout, /^Closed 2026-01 in USD\./);
  assert.match(closed.stdout, /Expenses:Rent\s+12\.50/);
  assert.match(closed.stdout, /Assets:Cash\s+12\.50/);
  const later = cli(["balance"], file).stdout;
  assert.match(later, /Expenses:Rent\s+12\.50/);
  assert.doesNotMatch(later, /Balance in USD/);
});

test("help mentions currency and rates", () => {
  assert.match(USAGE, /--currency <CODE>/);
  assert.match(USAGE, /--rates <file>/);
});

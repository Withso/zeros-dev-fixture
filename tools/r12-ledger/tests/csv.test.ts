import assert from "node:assert/strict";
import { test } from "node:test";
import { postingsToCsv } from "../src/csv.ts";
import type { Entry } from "../src/store.ts";

test("CSV export orders by date then id and quotes commas and quotes", () => {
  const entries: Entry[] = [
    {
      id: 2,
      date: "2026-02-01",
      description: 'Say "hi", pal',
      postings: [
        { account: "Assets:Cash, Main", debit: 100, credit: 0 },
        { account: "Income:Services", debit: 0, credit: 100 },
      ],
    },
    {
      id: 1,
      date: "2026-01-15",
      description: "January rent",
      postings: [
        { account: "Expenses:Rent", debit: 120000, credit: 0 },
        { account: "Assets:Cash", debit: 0, credit: 120000 },
      ],
    },
  ];
  assert.equal(postingsToCsv(entries), [
    "id,date,description,account,debit,credit",
    "1,2026-01-15,January rent,Expenses:Rent,1200.00,0.00",
    "1,2026-01-15,January rent,Assets:Cash,0.00,1200.00",
    '2,2026-02-01,"Say ""hi"", pal","Assets:Cash, Main",1.00,0.00',
    '2,2026-02-01,"Say ""hi"", pal",Income:Services,0.00,1.00',
  ].join("\n"));
});

test("CSV export of no entries is the header", () => {
  assert.equal(postingsToCsv([]), "id,date,description,account,debit,credit");
});

test("CSV export quotes a line break inside a field", () => {
  const csv = postingsToCsv([{
    id: 1,
    date: "2026-01-01",
    description: "line\nbreak",
    postings: [
      { account: "A", debit: 100, credit: 0 },
      { account: "B", debit: 0, credit: 100 },
    ],
  }]);
  assert.equal(csv, [
    "id,date,description,account,debit,credit",
    "1,2026-01-01,\"line\nbreak\",A,1.00,0.00",
    "1,2026-01-01,\"line\nbreak\",B,0.00,1.00",
  ].join("\n"));
});

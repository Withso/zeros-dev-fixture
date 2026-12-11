import assert from "node:assert/strict";
import { test } from "node:test";
import { postingsToCsv } from "../src/csv.ts";
import type { Entry } from "../src/store.ts";

test("CSV export orders by date then id and quotes commas, quotes, and line breaks", () => {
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
    {
      id: 4,
      date: "2026-01-15",
      description: "a\nb",
      postings: [
        { account: "A", debit: 50, credit: 0 },
        { account: "B", debit: 0, credit: 50 },
      ],
    },
    {
      id: 3,
      date: "2026-01-15",
      description: "Earlier same day",
      postings: [
        { account: "A", debit: 25, credit: 0 },
        { account: "B", debit: 0, credit: 25 },
      ],
    },
  ];
  const originalIds = entries.map((entry) => entry.id);
  assert.equal(postingsToCsv(entries), [
    "id,date,description,account,debit,credit",
    "1,2026-01-15,January rent,Expenses:Rent,1200.00,0.00",
    "1,2026-01-15,January rent,Assets:Cash,0.00,1200.00",
    "3,2026-01-15,Earlier same day,A,0.25,0.00",
    "3,2026-01-15,Earlier same day,B,0.00,0.25",
    '4,2026-01-15,"a\nb",A,0.50,0.00',
    '4,2026-01-15,"a\nb",B,0.00,0.50',
    '2,2026-02-01,"Say ""hi"", pal","Assets:Cash, Main",1.00,0.00',
    '2,2026-02-01,"Say ""hi"", pal",Income:Services,0.00,1.00',
  ].join("\n"));
  assert.deepEqual(entries.map((entry) => entry.id), originalIds);
});

test("CSV export of no entries is the header", () => {
  assert.equal(postingsToCsv([]), "id,date,description,account,debit,credit");
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { parseCsv } from "../src/csv.ts";

const fixtureDir = join(import.meta.dirname, "fixtures");
const readFixture = (name: string) => readFile(join(fixtureDir, name), "utf8");

test("parses quoted fixtures, including an embedded newline and a quote at EOF", async () => {
  assert.deepEqual(parseCsv(await readFixture("quoted.csv")), [
    ["name", "note"],
    ["Chen, Wei", 'said "hello"'],
    ["Alice", "line 1\nline 2"],
  ]);
  assert.deepEqual(parseCsv(await readFixture("quotes-eof.csv")), [["a"], ['"']]);
  assert.deepEqual(parseCsv(await readFixture("multiline-header.csv")), [
    ["line\nbreak", "value"],
    ["text", "1"],
  ]);
});

test("keeps surrounding spaces and skips the BOM, CRLF, and blank lines", async () => {
  assert.equal(await readFixture("whitespace.csv"), " value \n1\n1.0\n 1 \n 10 \n");
  assert.deepEqual(parseCsv(await readFixture("whitespace.csv")), [
    [" value "],
    ["1"],
    ["1.0"],
    [" 1 "],
    [" 10 "],
  ]);
  assert.equal(await readFixture("breaks.csv"), "\uFEFFvalue\r\n\r\n1\r\n3");
  assert.deepEqual(parseCsv(await readFixture("breaks.csv")), [["value"], ["1"], ["3"]]);
  assert.deepEqual(parseCsv(await readFixture("blanks.csv")), [
    ["a", "b"],
    ["1", "2"],
    ["3", "4"],
  ]);
  assert.deepEqual(parseCsv(await readFixture("empty-cells.csv")), [
    ["value", "empty"],
    ["", ""],
    ["   ", " "],
    ["0", ""],
  ]);
  assert.deepEqual(parseCsv(await readFixture("spaced-numbers.csv")), [["n"], [" 1e2 "], ["+2"]]);
});

test("parses quotes, blank lines, CR breaks, and an empty final field", () => {
  assert.deepEqual(parseCsv('a,b\n"x,y","say ""hi"""\n'), [
    ["a", "b"],
    ["x,y", 'say "hi"'],
  ]);
  assert.deepEqual(parseCsv("a,b\r1,2\r"), [
    ["a", "b"],
    ["1", "2"],
  ]);
  assert.deepEqual(parseCsv("a,b\n\n1,2\n"), [
    ["a", "b"],
    ["1", "2"],
  ]);
  assert.deepEqual(parseCsv('a\n""""'), [["a"], ['"']]);
  assert.deepEqual(parseCsv("a,b\n1,\n"), [
    ["a", "b"],
    ["1", ""],
  ]);
  assert.deepEqual(parseCsv("a;b\n1;2\n"), [["a;b"], ["1;2"]]);
});

test("splits on a custom delimiter and keeps that character inside quotes", () => {
  assert.deepEqual(parseCsv('a;b\n"1,2";3\n', ";"), [
    ["a", "b"],
    ["1,2", "3"],
  ]);
  assert.deepEqual(parseCsv("a\tb\n1\t2\n", "\t"), [
    ["a", "b"],
    ["1", "2"],
  ]);
  assert.throws(() => parseCsv("a", ";;"), /Delimiter must be one character/);
  assert.throws(() => parseCsv("a", '"'), /Delimiter must be one character/);
  assert.throws(() => parseCsv("a", "\n"), /Delimiter must be one character/);
});

const invalidFixtures = [
  ["invalid/short.csv", "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1."],
  ["invalid/extra.csv", "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 3."],
  [
    "invalid/unclosed.csv",
    "Invalid CSV at line 2, record 2, field 2: Unclosed quoted field at end of file.",
  ],
  [
    "invalid/quote.csv",
    'Invalid CSV at line 2, record 2, field 2: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  ],
  ["invalid/nul.csv", "Invalid CSV at line 2: NUL bytes are not allowed."],
] as const;

test("invalid fixtures name the line, record, and field", async () => {
  for (const [name, message] of invalidFixtures) {
    const csv = await readFixture(name);
    assert.throws(() => parseCsv(csv), { message }, name);
  }
});

const invalidCases = [
  {
    name: "a quote inside an unquoted field",
    csv: 'a,b\n1,ba"d\n',
    message:
      'Invalid CSV at line 2, record 2, field 2: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  },
  {
    name: "whitespace before an opening quote",
    csv: 'a,b\n1, "bad"\n',
    message:
      'Invalid CSV at line 2, record 2, field 2: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  },
  {
    name: "text after a closing quote",
    csv: 'a,b\n1,"bad"junk\n',
    message:
      "Invalid CSV at line 2, record 2, field 2: Unexpected character after a closing quote; expected a separator, newline, or end of file.",
  },
  {
    name: "whitespace after a closing quote",
    csv: 'a,b\n1,"bad" \n',
    message:
      "Invalid CSV at line 2, record 2, field 2: Unexpected character after a closing quote; expected a separator, newline, or end of file.",
  },
  {
    name: "an unclosed quote at EOF",
    csv: 'a,b\n1,"bad',
    message: "Invalid CSV at line 2, record 2, field 2: Unclosed quoted field at end of file.",
  },
  {
    name: "an escaped quote without a closing quote at EOF",
    csv: 'a,b\n1,"bad""',
    message: "Invalid CSV at line 2, record 2, field 2: Unclosed quoted field at end of file.",
  },
  {
    name: "an unclosed CRLF multiline field",
    csv: 'a,b\r\n1,"one\r\ntwo\r\n',
    message: "Invalid CSV at line 4, record 2, field 2: Unclosed quoted field at end of file.",
  },
  {
    name: "a bad closing quote after an embedded CRLF",
    csv: 'a,b\r\n1,"one\r\ntwo"x\r\n',
    message:
      "Invalid CSV at line 3, record 2, field 2: Unexpected character after a closing quote; expected a separator, newline, or end of file.",
  },
  {
    name: "a malformed quote in the header",
    csv: 'a"bad,b\n1,2\n',
    message:
      'Invalid CSV at line 1, record 1, field 1: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  },
  {
    name: "a malformed quote after a BOM, blank lines, and valid data",
    csv: '\uFEFF\r\na,b\r\n\r\n1,2\r\n3,ba"d\r\n',
    message:
      'Invalid CSV at line 5, record 3, field 2: Unexpected quote in an unquoted field; quote the entire field and escape embedded quotes as "".',
  },
  {
    name: "a NUL byte on the first line",
    csv: "a\0,b\n1,2\n",
    message: "Invalid CSV at line 1: NUL bytes are not allowed.",
  },
  {
    name: "a NUL byte after blank lines",
    csv: "\n\n\0",
    message: "Invalid CSV at line 3: NUL bytes are not allowed.",
  },
  {
    name: "a missing column",
    csv: "a,b\n1\n",
    message: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.",
  },
  {
    name: "an extra column",
    csv: "a,b\n1,2,3\n",
    message: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 3.",
  },
  {
    name: "an extra trailing delimiter at EOF",
    csv: "a,b\n1,2,",
    message: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 3.",
  },
  {
    name: "a short record after multiline CRLF data",
    csv: 'a,b\r\n"one\r\ntwo"',
    message: "Invalid CSV at line 3, record 2: Expected 2 columns from the header, found 1.",
  },
  {
    name: "a short record with a comma in the quoted header",
    csv: '"a,b",c\n1\n',
    message: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.",
  },
  {
    name: "an extra field with a one-column header",
    csv: "a\n1,2\n",
    message: "Invalid CSV at line 2, record 2: Expected 1 column from the header, found 2.",
  },
  {
    name: "a short record with CR-only newlines",
    csv: "a,b\r1\r",
    message: "Invalid CSV at line 2, record 2: Expected 2 columns from the header, found 1.",
  },
];

for (const { name, csv, message } of invalidCases) {
  test(`rejects ${name}`, () => {
    assert.throws(() => parseCsv(csv), { message });
  });
}

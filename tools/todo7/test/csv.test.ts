import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCsvField, parseTodoCsv, serializeTodoCsv, type CsvTodo } from "./csv.ts";

function row(partial: Partial<CsvTodo> = {}): CsvTodo {
  return {
    id: "1",
    text: "Ship report",
    done: "false",
    tags: "work",
    due: "2026-12-15",
    createdAt: "2026-12-06T00:00:00.000Z",
    ...partial,
  };
}

test("plain fields stay unquoted", () => {
  const csv = serializeTodoCsv([row()]);
  assert.equal(
    csv,
    "id,text,done,tags,due,createdAt\n1,Ship report,false,work,2026-12-15,2026-12-06T00:00:00.000Z\n",
  );
  assert.equal(formatCsvField("Ship report"), "Ship report");
  assert.deepEqual(parseTodoCsv(csv), [row()]);
});

test("a comma inside text is quoted and round-trips", () => {
  const todo = row({ text: "Buy milk, eggs, and bread" });
  const csv = serializeTodoCsv([todo]);
  assert.match(csv, /,"Buy milk, eggs, and bread",/);
  assert.deepEqual(parseTodoCsv(csv), [todo]);
});

test("embedded quotes are doubled inside a quoted field", () => {
  const todo = row({ text: 'Say "hello"' });
  assert.equal(formatCsvField(todo.text), '"Say ""hello"""');
  assert.deepEqual(parseTodoCsv(serializeTodoCsv([todo])), [todo]);
});

test("a newline inside text is quoted and round-trips", () => {
  const todo = row({ text: "line1\nline2" });
  const csv = serializeTodoCsv([todo]);
  assert.match(csv, /"line1\nline2"/);
  assert.deepEqual(parseTodoCsv(csv), [todo]);
});

test("CR and CRLF inside a quoted field round-trip", () => {
  const cr = row({ id: "1", text: "before\rafter" });
  const crlf = row({ id: "2", text: "before\r\nafter" });
  const csv = serializeTodoCsv([cr, crlf]);
  assert.match(csv, /"before\rafter"/);
  assert.match(csv, /"before\r\nafter"/);
  assert.deepEqual(parseTodoCsv(csv), [cr, crlf]);
  const crlfFile = [
    "id,text,done,tags,due,createdAt",
    '1,"before\rafter",false,work,2026-12-15,2026-12-06T00:00:00.000Z',
    '2,"before\r\nafter",false,work,2026-12-15,2026-12-06T00:00:00.000Z',
    "",
  ].join("\r\n");
  assert.deepEqual(parseTodoCsv(crlfFile), [cr, crlf]);
});

test("empty text, tags, due, and createdAt stay empty fields", () => {
  const todo = row({ text: "", tags: "", due: "", createdAt: "" });
  const csv = serializeTodoCsv([todo]);
  assert.match(csv, /\n1,,false,,,\n/);
  assert.deepEqual(parseTodoCsv(csv), [todo]);
  assert.deepEqual(parseTodoCsv('id,text,done,tags,due,createdAt\n2,"",true,"",,\n'), [
    row({ id: "2", text: "", done: "true", tags: "", due: "", createdAt: "" }),
  ]);
});

test("a field that is only a comma or only a quote round-trips", () => {
  const comma = row({ text: "," });
  const quote = row({ id: "2", text: '"' });
  assert.equal(formatCsvField(","), '","');
  assert.equal(formatCsvField('"'), '""""');
  assert.deepEqual(parseTodoCsv(serializeTodoCsv([comma, quote])), [comma, quote]);
});

test("commas between tags stay inside one field", () => {
  const todo = row({ tags: "home,errand,work" });
  const csv = serializeTodoCsv([todo]);
  assert.match(csv, /,false,"home,errand,work",2026-12-15,/);
  const [parsed] = parseTodoCsv(csv);
  assert.equal(parsed.tags, "home,errand,work");
  assert.equal(parsed.due, "2026-12-15");
});

test("a trailing newline does not add an empty record", () => {
  const csv = `${serializeTodoCsv([row()])}\n`;
  assert.deepEqual(parseTodoCsv(csv), [row()]);
  assert.deepEqual(parseTodoCsv("id,text,done,tags,due,createdAt\n"), []);
  assert.deepEqual(parseTodoCsv(""), []);
});

test("records use the header column order", () => {
  const todo = row({ id: "7", text: "Notes", done: "true", tags: "", due: "", createdAt: "" });
  const [parsed] = parseTodoCsv(serializeTodoCsv([todo]));
  assert.deepEqual(Object.keys(parsed), ["id", "text", "done", "tags", "due", "createdAt"]);
  assert.deepEqual(parsed, todo);
  assert.throws(() => parseTodoCsv("id,text,done,tags,due,createdAt\n1,only\n"), /expected 6 fields, got 2/);
  assert.throws(() => parseTodoCsv('id,text,done,tags,due,createdAt\n1,"unterminated\n'), /unterminated quoted field/);
});

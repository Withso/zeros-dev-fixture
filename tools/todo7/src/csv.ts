import { MAX_TAG_COUNT } from "./limits.ts";
import type { Todo } from "./store.ts";
import { parseDueDate, parseTags, parseTaskText } from "./validate.ts";

export interface CsvTodo {
  text: string;
  done: boolean;
  tags: string[];
  due: string | null;
}

const HEADER = ["text", "done", "tags", "due"];

export function formatTodoCsv(todos: Array<Pick<Todo, "text" | "done" | "tags" | "due">>): string {
  return formatCsv([
    HEADER,
    ...todos.map((todo) => [todo.text, todo.done ? "true" : "false", todo.tags.join(","), todo.due ?? ""]),
  ]);
}

export function parseTodoCsv(input: string): CsvTodo[] {
  const rows = parseCsv(input);
  if (rows.length > 0 && rows[rows.length - 1].every((cell) => cell === "")) rows.pop();
  if (rows.length === 0) throw new Error("expected header text,done,tags,due");
  const [header, ...records] = rows;
  if (header.length !== HEADER.length || header.some((cell, index) => cell !== HEADER[index])) {
    throw new Error("row 1: expected header text,done,tags,due");
  }
  return records.map((row, index) => parseRecord(row, index + 2));
}

function parseRecord(row: string[], rowNumber: number): CsvTodo {
  if (row.length !== HEADER.length) {
    throw new Error(`row ${rowNumber}: expected exactly 4 fields (text,done,tags,due)`);
  }
  let text: string;
  try {
    text = parseTaskText([row[0]]);
  } catch (err) {
    throw new Error(`row ${rowNumber}: ${message(err).replace(/^add requires some text; /, "")}`);
  }
  const flag = row[1].trim().toLowerCase();
  if (flag !== "true" && flag !== "false") {
    throw new Error(`row ${rowNumber}: done must be true or false; got ${JSON.stringify(row[1])}.`);
  }
  let tags: string[] = [];
  if (row[2].trim() !== "") {
    try {
      tags = parseTags([row[2]], { max: MAX_TAG_COUNT });
    } catch (err) {
      throw new Error(`row ${rowNumber}: ${message(err)}`);
    }
  }
  let due: string | null = null;
  if (row[3] !== "") {
    try {
      due = parseDueDate("due", row[3]);
    } catch (err) {
      throw new Error(`row ${rowNumber}: ${message(err)}`);
    }
  }
  return { text, done: flag === "true", tags, due };
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function parseCsv(input: string): string[][] {
  const text = input.startsWith("\ufeff") ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let state: "start" | "plain" | "quoted" | "closed" = "start";
  const fail = (detail: string): never => {
    throw new Error(`row ${rows.length + 1}: ${detail}`);
  };
  const endField = () => {
    row.push(field);
    field = "";
    state = "start";
  };

  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (state === "quoted") {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index++;
        } else state = "closed";
      } else field += character;
      continue;
    }
    if (character === ",") {
      endField();
      continue;
    }
    if (character === "\r" || character === "\n") {
      endField();
      rows.push(row);
      row = [];
      if (character === "\r" && text[index + 1] === "\n") index++;
      continue;
    }
    if (state === "closed") fail("unexpected text after a closing quote");
    if (character === '"') {
      if (state !== "start") fail("a quote inside an unquoted field must be escaped in a quoted field");
      state = "quoted";
    } else {
      field += character;
      state = "plain";
    }
  }
  if (state === "quoted") fail("unterminated quoted field");
  if (state !== "start" || row.length > 0) {
    endField();
    rows.push(row);
  }
  return rows;
}

function formatCsv(rows: string[][]): string {
  const escape = (field: string) => (/[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field);
  return rows.map((row) => row.map(escape).join(",")).join("\n");
}

// Strict CSV parsing: quotes may open only at the start of a field, and a
// closing quote must be followed by a delimiter, record ending, or EOF.
export function parseCsv(input: string): string[][] {
  const text = input.startsWith("\ufeff") ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let state: "start" | "plain" | "quoted" | "closed" = "start";
  const error = (message: string): never => {
    throw new Error(`row ${rows.length + 1}: ${message}`);
  };
  const endField = () => { row.push(field); field = ""; state = "start"; };

  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (state === "quoted") {
      if (character === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else state = "closed";
      } else field += character;
      continue;
    }
    if (character === ",") { endField(); continue; }
    if (character === "\r" || character === "\n") {
      endField();
      rows.push(row);
      row = [];
      if (character === "\r" && text[i + 1] === "\n") i++;
      continue;
    }
    if (state === "closed") error("unexpected text after a closing quote");
    if (character === '"') {
      if (state !== "start") error("a quote inside an unquoted field must be escaped in a quoted field");
      state = "quoted";
    } else {
      field += character;
      state = "plain";
    }
  }
  if (state === "quoted") error("unterminated quoted field");
  if (state !== "start" || row.length) {
    endField();
    rows.push(row);
  }
  return rows;
}

export function formatCsv(rows: string[][]): string {
  const escape = (field: string) => /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
  return rows.map(row => row.map(escape).join(",")).join("\r\n");
}

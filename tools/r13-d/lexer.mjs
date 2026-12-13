// Lexer: turns source text into tokens.

import { CalcError } from "./errors.mjs";

const OPERATORS = new Set(["+", "-", "*", "/", "^"]);

const isDigit = (c) => c >= "0" && c <= "9";
const isIdentStart = (c) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
const isIdentPart = (c) => isIdentStart(c) || isDigit(c);

// Returns tokens:
//   { type: "num" | "ident" | "op" | "lparen" | "rparen" | "comma" | "assign" | "end", value, pos }.
// Number tokens also carry `text`, the literal exactly as written. The final token is always "end".
export function tokenize(src) {
  if (typeof src !== "string") {
    throw new TypeError("expected an expression string");
  }
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
    } else if (isDigit(c) || (c === "." && isDigit(src[i + 1] ?? ""))) {
      const start = i;
      while (isDigit(src[i] ?? "")) i++;
      if (src[i] === ".") {
        i++;
        while (isDigit(src[i] ?? "")) i++;
      }
      if (src[i] === "e" || src[i] === "E") {
        let j = i + 1;
        if (src[j] === "+" || src[j] === "-") j++;
        if (isDigit(src[j] ?? "")) {
          while (isDigit(src[j] ?? "")) j++;
          i = j;
        }
      }
      if (src[i] === "." || isIdentStart(src[i] ?? "")) {
        throw new CalcError(`Malformed number "${src.slice(start, i + 1)}"`, start);
      }
      tokens.push({ type: "num", value: Number(src.slice(start, i)), text: src.slice(start, i), pos: start });
    } else if (isIdentStart(c)) {
      const start = i;
      while (isIdentPart(src[i] ?? "")) i++;
      tokens.push({ type: "ident", value: src.slice(start, i), pos: start });
    } else if (OPERATORS.has(c)) {
      tokens.push({ type: "op", value: c, pos: i });
      i++;
    } else if (c === "(") {
      tokens.push({ type: "lparen", value: c, pos: i });
      i++;
    } else if (c === ")") {
      tokens.push({ type: "rparen", value: c, pos: i });
      i++;
    } else if (c === ",") {
      tokens.push({ type: "comma", value: c, pos: i });
      i++;
    } else if (c === "=") {
      tokens.push({ type: "assign", value: c, pos: i });
      i++;
    } else {
      throw new CalcError(`Unexpected character "${c}"`, i);
    }
  }
  tokens.push({ type: "end", value: null, pos: src.length });
  return tokens;
}

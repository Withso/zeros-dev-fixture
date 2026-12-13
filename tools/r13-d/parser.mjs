// Parser: recursive-descent parser producing an AST from source text or tokens.
//
// Grammar (lowest to highest precedence):
//   stmt       := definition | expr
//   definition := identifier "(" [identifier ("," identifier)*] ")" "=" expr
//   expr       := term (("+" | "-") term)*
//   term       := unary (("*" | "/") unary)*
//   unary      := "-" unary | power
//   power      := primary ("^" unary)?        right-associative; -2^2 is -(2^2)
//   primary    := number | call | identifier | "(" expr ")"
//   call       := identifier "(" [expr ("," expr)*] ")"

import { CalcError } from "./errors.mjs";
import { tokenize } from "./lexer.mjs";

// Parses a string (or a token array from tokenize) into an AST:
//   { type: "num", value } | { type: "var", name }
//   { type: "neg", operand } | { type: "bin", op, left, right }
//   { type: "call", name, args }
//   { type: "def", name, params, body }          (only as the whole statement)
// With { exact: true }, "num" nodes also carry `text`, the literal as written.
export function parse(input, { exact = false } = {}) {
  const tokens = typeof input === "string" ? tokenize(input) : input;
  if (!Array.isArray(tokens) || tokens.length === 0 || tokens.at(-1).type !== "end") {
    throw new TypeError("expected a string or a token array from tokenize()");
  }
  let p = 0;
  const peek = () => tokens[p];
  const next = () => tokens[p++];
  const isOp = (t, ...ops) => t.type === "op" && ops.includes(t.value);

  function describe(t) {
    return t.type === "end" ? "end of input" : `"${t.value}"`;
  }

  function expr() {
    let left = term();
    while (isOp(peek(), "+", "-")) {
      const op = next().value;
      left = { type: "bin", op, left, right: term() };
    }
    return left;
  }

  function term() {
    let left = unary();
    while (isOp(peek(), "*", "/")) {
      const op = next().value;
      left = { type: "bin", op, left, right: unary() };
    }
    return left;
  }

  function unary() {
    if (isOp(peek(), "-")) {
      next();
      return { type: "neg", operand: unary() };
    }
    return power();
  }

  function power() {
    const base = primary();
    if (isOp(peek(), "^")) {
      next();
      return { type: "bin", op: "^", left: base, right: unary() };
    }
    return base;
  }

  function primary() {
    const t = next();
    if (t.type === "num") {
      // With `exact`, number nodes keep their source text so the evaluator can read
      // them as exact decimals instead of rounded doubles.
      return exact ? { type: "num", value: t.value, text: t.text } : { type: "num", value: t.value };
    }
    if (t.type === "ident") {
      if (peek().type !== "lparen") return { type: "var", name: t.value };
      next();
      const args = [];
      if (peek().type !== "rparen") {
        for (;;) {
          args.push(expr());
          if (peek().type !== "comma") break;
          next();
        }
      }
      const close = next();
      if (close.type !== "rparen") {
        throw new CalcError(`Expected "," or ")" but found ${describe(close)}`, close.pos);
      }
      return { type: "call", name: t.value, args };
    }
    if (t.type === "lparen") {
      const inner = expr();
      const close = next();
      if (close.type !== "rparen") {
        throw new CalcError(`Expected ")" but found ${describe(close)}`, close.pos);
      }
      return inner;
    }
    throw new CalcError(`Unexpected ${describe(t)}`, t.pos);
  }

  // `name(params) = body`: the first ")" followed by "=" marks a definition.
  function definition() {
    if (tokens[0].type !== "ident" || tokens[1]?.type !== "lparen") return null;
    let close = 2;
    while (tokens[close].type !== "rparen" && tokens[close].type !== "end") close++;
    if (tokens[close].type !== "rparen" || tokens[close + 1].type !== "assign") return null;

    const name = tokens[0].value;
    const params = [];
    for (let i = 2; i < close; i++) {
      const t = tokens[i];
      const expectParam = i === 2 || tokens[i - 1].type === "comma";
      if (expectParam && t.type === "ident") {
        if (params.includes(t.value)) {
          throw new CalcError(`Duplicate parameter "${t.value}"`, t.pos);
        }
        params.push(t.value);
      } else if (!(t.type === "comma" && !expectParam)) {
        throw new CalcError(`Invalid parameter list for "${name}"`, t.pos);
      }
    }
    if (close > 2 && tokens[close - 1].type === "comma") {
      throw new CalcError(`Invalid parameter list for "${name}"`, tokens[close - 1].pos);
    }
    p = close + 2;
    return { type: "def", name, params, body: expr() };
  }

  const ast = definition() ?? expr();
  const rest = peek();
  if (rest.type !== "end") {
    throw new CalcError(`Unexpected ${describe(rest)}`, rest.pos);
  }
  return ast;
}

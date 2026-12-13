// Parser: recursive descent from tokens (or source text) to an AST.
//
// Grammar (lowest to highest precedence):
//   statement  := definition | expr
//   definition := IDENT '(' [IDENT (',' IDENT)*] ')' '=' expr
//   expr       := term (('+' | '-') term)*
//   term       := unary (('*' | '/') unary)*
//   unary      := ('-' | '+') unary | power
//   power      := primary ('^' unary)?   // right-associative; -2^2 === -4
//   primary    := NUMBER | IDENT | IDENT '(' [expr (',' expr)*] ')' | '(' expr ')'

import { CalcSyntaxError, tokenize } from './lexer.mjs';

const MAX_DEPTH = 200;

// AST nodes:
//   { type: 'num', value } | { type: 'var', name }
//   { type: 'unary', op, operand } | { type: 'binary', op, left, right }
//   { type: 'call', name, args } | { type: 'def', name, params, body }
// With `parse(src, { raw: true })` num nodes also carry `raw`, the literal's source text.
export function parse(input, { raw = false } = {}) {
  const tokens = typeof input === 'string' ? tokenize(input) : input;
  if (!Array.isArray(tokens) || tokens.length === 0 || tokens.at(-1).type !== 'eof') {
    throw new TypeError('parse expects a source string or a token array ending in eof');
  }
  let p = 0;
  let depth = 0;

  const peek = () => tokens[p];
  const next = () => tokens[p++];
  const isOp = (t, ...ops) => t.type === 'op' && ops.includes(t.value);
  const describe = (t) => (t.type === 'eof' ? 'end of input' : `"${t.value}"`);

  function enter() {
    if (++depth > MAX_DEPTH) {
      throw new CalcSyntaxError('Expression is nested too deeply', peek().pos);
    }
  }

  function parseExpr() {
    let left = parseTerm();
    while (isOp(peek(), '+', '-')) {
      const op = next().value;
      left = { type: 'binary', op, left, right: parseTerm() };
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (isOp(peek(), '*', '/')) {
      const op = next().value;
      left = { type: 'binary', op, left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary() {
    if (isOp(peek(), '-', '+')) {
      enter();
      const op = next().value;
      const operand = parseUnary();
      depth--;
      return { type: 'unary', op, operand };
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (isOp(peek(), '^')) {
      next();
      return { type: 'binary', op: '^', left: base, right: parseUnary() };
    }
    return base;
  }

  function parsePrimary() {
    const t = next();
    if (t.type === 'number') {
      const node = { type: 'num', value: t.value };
      if (raw) node.raw = t.raw ?? String(t.value);
      return node;
    }
    if (t.type === 'ident') {
      if (peek().type !== 'lparen') return { type: 'var', name: t.value };
      next();
      enter();
      const args = [];
      if (peek().type === 'rparen') {
        next();
      } else {
        for (;;) {
          args.push(parseExpr());
          const sep = next();
          if (sep.type === 'rparen') break;
          if (sep.type !== 'comma') {
            throw new CalcSyntaxError(`Expected "," or ")" but found ${describe(sep)}`, sep.pos);
          }
        }
      }
      depth--;
      return { type: 'call', name: t.value, args };
    }
    if (t.type === 'lparen') {
      enter();
      const inner = parseExpr();
      const close = next();
      if (close.type !== 'rparen') {
        throw new CalcSyntaxError(`Expected ")" but found ${describe(close)}`, close.pos);
      }
      depth--;
      return inner;
    }
    throw new CalcSyntaxError(`Unexpected ${describe(t)}`, t.pos);
  }

  function parseDefinition() {
    const name = next().value;
    next(); // '('
    const params = [];
    if (peek().type === 'rparen') {
      next();
    } else {
      for (;;) {
        const param = next();
        if (param.type !== 'ident') {
          throw new CalcSyntaxError(`Expected a parameter name but found ${describe(param)}`, param.pos);
        }
        if (params.includes(param.value)) {
          throw new CalcSyntaxError(`Duplicate parameter "${param.value}"`, param.pos);
        }
        params.push(param.value);
        const sep = next();
        if (sep.type === 'rparen') break;
        if (sep.type !== 'comma') {
          throw new CalcSyntaxError(`Expected "," or ")" but found ${describe(sep)}`, sep.pos);
        }
      }
    }
    const eq = next();
    if (eq.type !== 'eq') {
      throw new CalcSyntaxError(`Expected "=" but found ${describe(eq)}`, eq.pos);
    }
    return { type: 'def', name, params, body: parseExpr() };
  }

  // A statement is a definition when it looks like `name(` and contains an `=`.
  const isDefinition =
    tokens[0].type === 'ident' && tokens[1]?.type === 'lparen' && tokens.some((t) => t.type === 'eq');
  const ast = isDefinition ? parseDefinition() : parseExpr();
  const rest = peek();
  if (rest.type !== 'eof') {
    throw new CalcSyntaxError(`Unexpected ${describe(rest)}`, rest.pos);
  }
  return ast;
}

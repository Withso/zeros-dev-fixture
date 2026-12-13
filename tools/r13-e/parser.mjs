// Parser: recursive descent over the lexer's tokens, producing a syntax tree.
//
// Grammar (lowest to highest precedence):
//   statement := definition | expr
//   definition:= IDENT '(' (IDENT (',' IDENT)*)? ')' '=' expr
//   expr      := term (('+' | '-') term)*
//   term      := unary (('*' | '/') unary)*
//   unary     := ('-' | '+') unary | power
//   power     := primary ('^' unary)?        // right-associative: 2^3^2 = 2^(3^2)
//   primary   := NUMBER
//              | IDENT '(' (expr (',' expr)*)? ')'   // function call
//              | IDENT                               // variable
//              | '(' expr ')'
//
// Because unary sits above power, -2^2 is -(2^2) = -4, and 2^-2 is 2^(-2) = 0.25.

import { ParseError } from './errors.mjs';
import { tokenize, numberTextAt } from './lexer.mjs';

const MAX_DEPTH = 200; // parser nesting limit

function describe(token) {
  return token.type === 'eof' ? 'end of input' : `'${token.value}'`;
}

// AST nodes:
//   { type: 'num', value }
//   { type: 'var', name }
//   { type: 'unary', op, arg }
//   { type: 'binary', op, left, right }
//   { type: 'call', name, args }
//   { type: 'def', name, params, body }      (top level only)
// With { exact: true } and string input, `num` nodes also carry the literal's source `text`
// so the evaluator can read it exactly (see evaluator.mjs).
export function parse(input, { exact = false } = {}) {
  const tokens = typeof input === 'string' ? tokenize(input) : input;
  if (!Array.isArray(tokens) || tokens.length === 0 || tokens[tokens.length - 1]?.type !== 'eof') {
    throw new TypeError('parse expects a string or a token array ending in an eof token');
  }

  let idx = 0;
  let depth = 0;
  const peek = () => tokens[idx];
  const next = () => tokens[idx++];
  const isOp = (token, ...ops) => token.type === 'op' && ops.includes(token.value);

  function enter(token) {
    if (++depth > MAX_DEPTH) {
      throw new ParseError('expression is nested too deeply', token.pos);
    }
  }

  // Looks ahead for: IDENT '(' (IDENT (',' IDENT)*)? ')' '='
  function isDefinition() {
    if (tokens[0].type !== 'ident' || tokens[1]?.type !== 'lparen') return false;
    let i = 2;
    if (tokens[i].type !== 'rparen') {
      for (;;) {
        if (tokens[i].type !== 'ident') return false;
        i++;
        if (tokens[i].type !== 'comma') break;
        i++;
      }
    }
    return tokens[i].type === 'rparen' && tokens[i + 1]?.type === 'eq';
  }

  function parseDefinition() {
    const name = next().value;
    next(); // '('
    const params = [];
    while (peek().type !== 'rparen') {
      const param = next();
      if (params.includes(param.value)) {
        throw new ParseError(`duplicate parameter '${param.value}'`, param.pos);
      }
      params.push(param.value);
      if (peek().type === 'comma') next();
    }
    next(); // ')'
    next(); // '='
    return { type: 'def', name, params, body: parseExpr() };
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
    const token = peek();
    if (isOp(token, '-', '+')) {
      next();
      enter(token);
      const arg = parseUnary();
      depth--;
      return { type: 'unary', op: token.value, arg };
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    const token = peek();
    if (isOp(token, '^')) {
      next();
      enter(token);
      const exponent = parseUnary();
      depth--;
      return { type: 'binary', op: '^', left: base, right: exponent };
    }
    return base;
  }

  function parseCall(name) {
    const open = next(); // '('
    enter(open);
    const args = [];
    if (peek().type !== 'rparen') {
      args.push(parseExpr());
      while (peek().type === 'comma') {
        next();
        args.push(parseExpr());
      }
    }
    const close = peek();
    if (close.type !== 'rparen') {
      throw new ParseError(`expected ')' but found ${describe(close)}`, close.pos);
    }
    next();
    depth--;
    return { type: 'call', name, args };
  }

  function parsePrimary() {
    const token = next();
    switch (token.type) {
      case 'number':
        if (exact && typeof input === 'string') {
          return { type: 'num', value: token.value, text: numberTextAt(input, token.pos) ?? String(token.value) };
        }
        return { type: 'num', value: token.value };
      case 'ident':
        return peek().type === 'lparen' ? parseCall(token.value) : { type: 'var', name: token.value };
      case 'lparen': {
        enter(token);
        const inner = parseExpr();
        const close = peek();
        if (close.type !== 'rparen') {
          throw new ParseError(`expected ')' but found ${describe(close)}`, close.pos);
        }
        next();
        depth--;
        return inner;
      }
      default:
        throw new ParseError(`unexpected ${describe(token)}`, token.pos);
    }
  }

  const ast = isDefinition() ? parseDefinition() : parseExpr();
  const rest = peek();
  if (rest.type !== 'eof') {
    if (rest.type === 'eq' && ast.type === 'call') {
      throw new ParseError('invalid function definition: parameters must be plain identifiers', rest.pos);
    }
    throw new ParseError(`unexpected ${describe(rest)}`, rest.pos);
  }
  return ast;
}

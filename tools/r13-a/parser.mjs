// Parser: tokens -> AST (recursive descent).
//
// Grammar (lowest to highest precedence):
//   statement  = definition | expr
//   definition = IDENT "(" [IDENT ("," IDENT)*] ")" "=" expr
//   expr       = term (("+" | "-") term)*
//   term       = unary (("*" | "/") unary)*
//   unary      = ("-" | "+") unary | power
//   power      = primary ("^" unary)?          // right-associative: 2^3^2 = 2^(3^2)
//   primary    = NUMBER | IDENT | call | "(" expr ")"
//   call       = IDENT "(" [expr ("," expr)*] ")"
//
// Because unary sits above power, -2^2 is -(2^2) = -4, while 2^-1 is allowed.
//
// AST nodes:
//   { type: 'num', value }                 { type: 'var', name }
//   { type: 'unary', op, arg }             { type: 'binary', op, left, right }
//   { type: 'call', name, args }           { type: 'define', name, params, body }

import { CalcError } from './errors.mjs';
import { tokenize } from './lexer.mjs';

// The literal's source text rides along as a non-enumerable `raw` property, so the
// AST still compares equal to { type: 'num', value } but exact mode can read it.
function numNode(token) {
  const node = { type: 'num', value: token.value };
  Object.defineProperty(node, 'raw', { value: token.raw });
  return node;
}

function describe(token) {
  return token.type === 'eof' ? 'end of input' : `"${token.value}" at position ${token.pos}`;
}

function unexpected(token) {
  return new CalcError(`Unexpected ${token.type === 'eof' ? '' : 'token '}${describe(token)}`, token.pos);
}

// Parses an expression from tokens[start...]; the expression must run to the eof token.
function parseTokens(tokens, start = 0) {
  let i = start;

  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const isOp = (token, ...ops) => token.type === 'op' && ops.includes(token.value);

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
      const op = next().value;
      return { type: 'unary', op, arg: parseUnary() };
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

  function parseCall(name) {
    const open = next();
    const args = [];
    if (peek().type === 'rparen') {
      next();
      return { type: 'call', name, args };
    }
    for (;;) {
      args.push(parseExpr());
      const token = peek();
      if (token.type === 'comma') {
        next();
      } else if (token.type === 'rparen') {
        next();
        return { type: 'call', name, args };
      } else if (token.type === 'eof') {
        throw new CalcError(`Missing closing parenthesis for "(" at position ${open.pos}`, open.pos);
      } else {
        throw unexpected(token);
      }
    }
  }

  function parsePrimary() {
    const token = next();
    if (token.type === 'number') return numNode(token);
    if (token.type === 'ident') {
      return peek().type === 'lparen' ? parseCall(token.value) : { type: 'var', name: token.value };
    }
    if (token.type === 'lparen') {
      const inner = parseExpr();
      const close = peek();
      if (close.type !== 'rparen') {
        throw new CalcError(`Missing closing parenthesis for "(" at position ${token.pos}`, token.pos);
      }
      next();
      return inner;
    }
    throw unexpected(token);
  }

  const ast = parseExpr();
  if (peek().type !== 'eof') throw unexpected(peek());
  return ast;
}

/** Parses an expression string into an AST. */
export function parse(src) {
  return parseTokens(tokenize(src));
}

/**
 * Parses either an expression or a function definition such as `f(x, y) = x*y`.
 * Definitions return { type: 'define', name, params, body }.
 */
export function parseStatement(src) {
  const tokens = tokenize(src);
  const assignAt = tokens.findIndex((t) => t.type === 'assign');
  if (assignAt === -1) return parseTokens(tokens);

  const invalid = () =>
    new CalcError('Invalid function definition: expected name(params) = expression', tokens[assignAt].pos);
  if (tokens[0].type !== 'ident' || tokens[1].type !== 'lparen') throw invalid();

  const params = [];
  let i = 2;
  if (tokens[i].type !== 'rparen') {
    for (;;) {
      if (tokens[i].type !== 'ident') throw invalid();
      params.push(tokens[i++].value);
      if (tokens[i].type !== 'comma') break;
      i++;
    }
  }
  if (tokens[i].type !== 'rparen' || i + 1 !== assignAt) throw invalid();

  return { type: 'define', name: tokens[0].value, params, body: parseTokens(tokens, assignAt + 1) };
}

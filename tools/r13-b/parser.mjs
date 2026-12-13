// Stage 2 of the calculator: a recursive-descent parser from tokens to an AST.
//
// Grammar (lowest to highest precedence):
//
//   statement  := definition | expression
//   definition := IDENTIFIER '(' [IDENTIFIER (',' IDENTIFIER)*] ')' '=' expression
//   expression := term (('+' | '-') term)*
//   term       := unary (('*' | '/') unary)*
//   unary      := '-' unary | power
//   power      := primary ('^' unary)?          // right-associative
//   primary    := NUMBER
//               | IDENTIFIER '(' [expression (',' expression)*] ')'   // call
//               | IDENTIFIER                                          // variable
//               | '(' expression ')'
//
// Each level of the grammar is one function below, and the precedence of an
// operator is simply how deep in the chain its function sits:
// `+ -` < `* /` < unary `-` < `^`. `+ - * /` loop, so they are
// left-associative; `^` recurses through `unary`, so it is right-associative
// and its exponent may carry a unary minus (`2^-1`). Unary minus sits below
// `^`, so `-2^2` is -(2^2).

import { CalcError, tokenize } from './lexer.mjs';

export class ParseError extends CalcError {}

/** Maximum nesting depth (parentheses, unary minus, `^` chains, calls) the parser accepts. */
export const MAX_DEPTH = 500;

/**
 * Parse a string (or an array of tokens from `tokenize`) into an AST made of:
 *   { type: 'num', value }          // plus `text`, the literal as written, with `{ exact: true }`
 *   { type: 'var', name }
 *   { type: 'unary', op: '-', arg }
 *   { type: 'binary', op: '+' | '-' | '*' | '/' | '^', left, right }
 *   { type: 'call', name, args: [node, ...] }
 *   { type: 'def', name, params: [string, ...], body: node }   // `f(x) = ...`
 */
export function parse(input, { exact = false } = {}) {
  const tokens = typeof input === 'string' ? tokenize(input) : input;
  if (!Array.isArray(tokens)) {
    throw new TypeError('input must be a string or an array of tokens');
  }
  const endPos = tokens.length > 0 ? tokens[tokens.length - 1].end : 0;
  let index = 0;
  let depth = 0;

  const peek = () => tokens[index];
  const isOp = (token, ...ops) => token !== undefined && token.type === 'op' && ops.includes(token.value);

  function unexpected(token) {
    if (token === undefined) {
      return new ParseError('Unexpected end of input', endPos);
    }
    return new ParseError(`Unexpected '${token.text}' at position ${token.pos}`, token.pos);
  }

  function expectRparen(open) {
    const close = peek();
    if (close === undefined) {
      throw new ParseError(`Missing ')' to match '(' at position ${open.pos}`, endPos);
    }
    if (close.type !== 'rparen') throw unexpected(close);
    index++;
  }

  // `name(params) = ` at the very start of the input. Returns null when the
  // tokens do not have that shape, so the input is parsed as an expression.
  function parseDefinition() {
    const [nameToken, open] = tokens;
    if (nameToken?.type !== 'ident' || open?.type !== 'lparen') return null;
    let close = 2;
    while (close < tokens.length && tokens[close].type !== 'rparen') close++;
    if (tokens[close + 1]?.type !== 'equals') return null;

    const params = [];
    for (let k = 2; k < close; k++) {
      const token = tokens[k];
      if ((k - 2) % 2 === 0) {
        if (token.type !== 'ident') {
          throw new ParseError(
            `Expected a parameter name but found '${token.text}' at position ${token.pos}`,
            token.pos,
          );
        }
        if (params.includes(token.value)) {
          throw new ParseError(`Duplicate parameter '${token.value}' at position ${token.pos}`, token.pos);
        }
        params.push(token.value);
      } else if (token.type !== 'comma') {
        throw unexpected(token);
      }
    }
    if (close > 2 && (close - 2) % 2 === 0) {
      // The list ended with a comma, e.g. `f(x,) = ...`.
      throw unexpected(tokens[close]);
    }
    index = close + 2;
    return { type: 'def', name: nameToken.value, params, body: parseExpression() };
  }

  function parseExpression() {
    let left = parseTerm();
    while (isOp(peek(), '+', '-')) {
      const op = tokens[index++].value;
      left = { type: 'binary', op, left, right: parseTerm() };
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (isOp(peek(), '*', '/')) {
      const op = tokens[index++].value;
      left = { type: 'binary', op, left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary() {
    if (++depth > MAX_DEPTH) {
      throw new ParseError('Expression is nested too deeply', peek()?.pos ?? endPos);
    }
    try {
      if (isOp(peek(), '-')) {
        index++;
        return { type: 'unary', op: '-', arg: parseUnary() };
      }
      return parsePower();
    } finally {
      depth--;
    }
  }

  function parsePower() {
    const base = parsePrimary();
    if (isOp(peek(), '^')) {
      index++;
      // The exponent goes through parseUnary: this makes `^` right-associative
      // and allows a negative exponent (`2^-1`).
      return { type: 'binary', op: '^', left: base, right: parseUnary() };
    }
    return base;
  }

  function parseArguments(open) {
    const args = [];
    if (peek()?.type === 'rparen') {
      index++;
      return args;
    }
    for (;;) {
      args.push(parseExpression());
      if (peek()?.type === 'comma') {
        index++;
        continue;
      }
      expectRparen(open);
      return args;
    }
  }

  function parsePrimary() {
    const token = peek();
    if (token === undefined) throw unexpected(token);
    switch (token.type) {
      case 'number':
        index++;
        // Exact evaluation reads the literal from its text, not from the double.
        return exact ? { type: 'num', value: token.value, text: token.text } : { type: 'num', value: token.value };
      case 'ident': {
        index++;
        const open = peek();
        if (open?.type === 'lparen') {
          index++;
          return { type: 'call', name: token.value, args: parseArguments(open) };
        }
        return { type: 'var', name: token.value };
      }
      case 'lparen': {
        index++;
        const inner = parseExpression();
        expectRparen(token);
        return inner;
      }
      default:
        throw unexpected(token);
    }
  }

  const ast = parseDefinition() ?? parseExpression();
  if (index < tokens.length) throw unexpected(tokens[index]);
  return ast;
}

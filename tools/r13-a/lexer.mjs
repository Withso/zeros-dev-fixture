// Lexer: source text -> tokens.
//
// Token: { type, value, pos } where type is one of
//   number, ident, op (+ - * / ^), lparen, rparen, comma, assign (=), eof.
// Number tokens also carry `raw`, the literal's source text (used by exact mode).
// The list always ends with an 'eof' token.

import { CalcError } from './errors.mjs';

const OPERATORS = new Set(['+', '-', '*', '/', '^']);
const NUMBER_RE = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT_RE = /[A-Za-z_][A-Za-z0-9_]*/y;

function matchAt(re, src, pos) {
  re.lastIndex = pos;
  const m = re.exec(src);
  return m ? m[0] : null;
}

export function tokenize(src) {
  if (typeof src !== 'string') {
    throw new TypeError('Expected the expression to be a string');
  }
  const tokens = [];
  let pos = 0;
  while (pos < src.length) {
    const ch = src[pos];
    if (/\s/.test(ch)) {
      pos++;
      continue;
    }
    const num = matchAt(NUMBER_RE, src, pos);
    if (num !== null) {
      tokens.push({ type: 'number', value: Number(num), pos, raw: num });
      pos += num.length;
      continue;
    }
    const ident = matchAt(IDENT_RE, src, pos);
    if (ident !== null) {
      tokens.push({ type: 'ident', value: ident, pos });
      pos += ident.length;
      continue;
    }
    if (OPERATORS.has(ch)) {
      tokens.push({ type: 'op', value: ch, pos });
    } else if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, pos });
    } else if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, pos });
    } else if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos });
    } else if (ch === '=') {
      tokens.push({ type: 'assign', value: ch, pos });
    } else {
      throw new CalcError(`Unexpected character "${ch}" at position ${pos}`, pos);
    }
    pos++;
  }
  tokens.push({ type: 'eof', value: '', pos: src.length });
  return tokens;
}

// Lexer: turns source text into tokens.
// Token types: number, ident, op, lparen, rparen, comma, eq, eof.

import { TokenizeError } from './errors.mjs';

const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT = /[A-Za-z_][A-Za-z0-9_]*/y;
const WHITESPACE = /\s/;
const OPERATORS = '+-*/^';

// Token: { type: 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eq' | 'eof', value, pos }
export function tokenize(src) {
  if (typeof src !== 'string') {
    throw new TypeError('expression must be a string');
  }
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (WHITESPACE.test(ch)) {
      i++;
    } else if (OPERATORS.includes(ch)) {
      tokens.push({ type: 'op', value: ch, pos: i });
      i++;
    } else if (ch === '(' || ch === ')') {
      tokens.push({ type: ch === '(' ? 'lparen' : 'rparen', value: ch, pos: i });
      i++;
    } else if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos: i });
      i++;
    } else if (ch === '=') {
      tokens.push({ type: 'eq', value: ch, pos: i });
      i++;
    } else {
      NUMBER.lastIndex = i;
      const num = NUMBER.exec(src);
      if (num) {
        const value = Number(num[0]);
        if (!Number.isFinite(value)) {
          throw new TokenizeError(`number '${num[0]}' is out of range`, i);
        }
        tokens.push({ type: 'number', value, pos: i });
        i += num[0].length;
        continue;
      }
      IDENT.lastIndex = i;
      const id = IDENT.exec(src);
      if (id) {
        tokens.push({ type: 'ident', value: id[0], pos: i });
        i += id[0].length;
        continue;
      }
      throw new TokenizeError(`unexpected character '${ch}'`, i);
    }
  }
  tokens.push({ type: 'eof', value: null, pos: src.length });
  return tokens;
}

// The source text of the number literal starting at `pos`, or null if there is none.
export function numberTextAt(src, pos) {
  NUMBER.lastIndex = pos;
  return NUMBER.exec(src)?.[0] ?? null;
}

// Lexer: turns source text into tokens.
//
// Token: { type, value, pos } where type is one of
// 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'eq' | 'eof'.
// Number tokens also carry `raw`, their exact source text.
// The token list always ends with an eof token.

export class CalcSyntaxError extends Error {
  constructor(message, pos) {
    super(pos === undefined ? message : `${message} at position ${pos}`);
    this.name = 'CalcSyntaxError';
    this.pos = pos;
  }
}

const NUMBER_RE = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT_RE = /[A-Za-z_][A-Za-z0-9_]*/y;
const OPERATORS = '+-*/^';

export function tokenize(source) {
  if (typeof source !== 'string') {
    throw new TypeError('source must be a string');
  }
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9.]/.test(ch)) {
      NUMBER_RE.lastIndex = i;
      const m = NUMBER_RE.exec(source);
      if (!m) throw new CalcSyntaxError(`Invalid number "."`, i);
      tokens.push({ type: 'number', value: Number(m[0]), raw: m[0], pos: i });
      i += m[0].length;
    } else if (/[A-Za-z_]/.test(ch)) {
      IDENT_RE.lastIndex = i;
      const m = IDENT_RE.exec(source);
      tokens.push({ type: 'ident', value: m[0], pos: i });
      i += m[0].length;
    } else if (OPERATORS.includes(ch)) {
      tokens.push({ type: 'op', value: ch, pos: i });
      i++;
    } else if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, pos: i });
      i++;
    } else if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, pos: i });
      i++;
    } else if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos: i });
      i++;
    } else if (ch === '=') {
      tokens.push({ type: 'eq', value: ch, pos: i });
      i++;
    } else {
      throw new CalcSyntaxError(`Unexpected character "${ch}"`, i);
    }
  }
  tokens.push({ type: 'eof', value: '', pos: source.length });
  return tokens;
}

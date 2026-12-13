// Stage 1 of the calculator: turn source text into tokens.
//
// This module also defines the error base class shared by all stages
// (CalcError) and the tokenizer's own error (TokenizeError).

export class CalcError extends Error {
  constructor(message, position) {
    super(message);
    this.name = new.target.name;
    if (position !== undefined) this.position = position;
  }
}
export class TokenizeError extends CalcError {}

const NUMBER_RE = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT_RE = /[A-Za-z_][A-Za-z0-9_]*/y;
const WHITESPACE_RE = /\s/;
const OPERATORS = '+-*/^';

function matchAt(re, source, index) {
  re.lastIndex = index;
  const m = re.exec(source);
  return m ? m[0] : null;
}

/**
 * Split `source` into tokens. Each token is
 * `{ type, value, text, pos, end }` where `type` is 'number', 'ident', 'op',
 * 'lparen', 'rparen', 'comma' or 'equals'; `value` is a Number for numbers and
 * the text otherwise.
 */
export function tokenize(source) {
  if (typeof source !== 'string') {
    throw new TypeError('source must be a string');
  }
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (WHITESPACE_RE.test(ch)) {
      i++;
      continue;
    }
    const num = matchAt(NUMBER_RE, source, i);
    if (num !== null) {
      const value = Number(num);
      if (!Number.isFinite(value)) {
        throw new TokenizeError(`Number '${num}' is too large`, i);
      }
      tokens.push({ type: 'number', value, text: num, pos: i, end: i + num.length });
      i += num.length;
      continue;
    }
    const ident = matchAt(IDENT_RE, source, i);
    if (ident !== null) {
      tokens.push({ type: 'ident', value: ident, text: ident, pos: i, end: i + ident.length });
      i += ident.length;
      continue;
    }
    if (OPERATORS.includes(ch)) {
      tokens.push({ type: 'op', value: ch, text: ch, pos: i, end: i + 1 });
    } else if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, text: ch, pos: i, end: i + 1 });
    } else if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, text: ch, pos: i, end: i + 1 });
    } else if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, text: ch, pos: i, end: i + 1 });
    } else if (ch === '=') {
      tokens.push({ type: 'equals', value: ch, text: ch, pos: i, end: i + 1 });
    } else {
      throw new TokenizeError(`Unexpected character '${ch}' at position ${i}`, i);
    }
    i++;
  }
  return tokens;
}

// The inverse of the parser: turn an AST back into source text.
//
//   unparse(ast, options)         AST    -> source text
//   prettyPrint(source, options)  source -> normalised source text
//
// Options (both functions):
//   style:  'minimal' (default) uses only the parentheses the grammar needs;
//           'full' parenthesises every operator expression that is an operand,
//           which shows exactly how precedence and associativity group it.
//   spaces: true (default) puts spaces around binary operators and `=` and
//           after commas; false gives compact output such as `f(x,y)=x*y`.
//
// For any AST produced by `parse`, `parse(unparse(ast, options))` is the same
// AST again, whatever the options. (Hand-built ASTs holding a negative number
// node print as `-3`, which parses back as a unary minus applied to 3.)
//
// Number literals: an AST parsed with `parse(source, { exact: true })` carries
// each literal's text and it is printed as written (`0.50`, `1e3`); other ASTs
// print the number's JavaScript string (`0.5`, `1000`, `1e+21`).
//
// Minimal parenthesisation follows the parser's grammar. Precedence, loosest
// to tightest: `+ -` (1), `* /` (2), unary `-` (3), `^` (4), atoms (5).
//   - `+ - * /` are left-associative: the left operand needs parentheses when
//     it binds looser than the operator, the right operand also when it binds
//     equally (`1 - (2 - 3)`, `1 + (2 + 3)`).
//   - `^` is right-associative and unary minus binds looser than it: the left
//     operand needs parentheses unless it is an atom (`(2 ^ 3) ^ 2`,
//     `(-2) ^ 2`), the right operand only when it is a `+ - * /` expression
//     (`2 ^ 3 ^ 2`, `2 ^ -1`, `2 ^ (1 + 1)`).
//   - unary minus needs parentheses around a `+ - * /` operand (`-(1 + 2)`) but
//     not around `^` or another minus (`-2 ^ 2`, `--x`).
// Call arguments and a definition's body are complete expressions and never
// need parentheses of their own.

import { parse } from './parser.mjs';

const DEFINITION = 0;
const ADDITIVE = 1;
const MULTIPLICATIVE = 2;
const UNARY = 3;
const POWER = 4;
const ATOM = 5;

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const NUMBER_TEXT_RE = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

const BINARY_PRECEDENCE = new Map([
  ['+', ADDITIVE],
  ['-', ADDITIVE],
  ['*', MULTIPLICATIVE],
  ['/', MULTIPLICATIVE],
  ['^', POWER],
]);

function invalid(message) {
  return new TypeError(`Invalid AST: ${message}`);
}

function identifier(name, what) {
  if (typeof name !== 'string' || !IDENTIFIER_RE.test(name)) {
    throw invalid(`${what} must be an identifier, got ${String(name)}`);
  }
  return name;
}

function numberText(node) {
  if (node.text !== undefined) {
    if (typeof node.text !== 'string' || !NUMBER_TEXT_RE.test(node.text)) {
      throw invalid(`number text must be a plain number literal, got ${String(node.text)}`);
    }
    return node.text;
  }
  if (typeof node.value !== 'number' || !Number.isFinite(node.value)) {
    throw invalid(`a number node needs a finite number value, got ${String(node.value)}`);
  }
  return String(node.value);
}

/**
 * Convert an AST (as returned by `parse`) back to source text; see the notes
 * at the top of this file for the options and the round-trip guarantee.
 * Throws a TypeError for a malformed AST or invalid options.
 */
export function unparse(ast, { style = 'minimal', spaces = true } = {}) {
  if (style !== 'minimal' && style !== 'full') {
    throw new TypeError(`style must be 'minimal' or 'full', got ${String(style)}`);
  }
  const full = style === 'full';
  const space = spaces ? ' ' : '';
  const comma = spaces ? ', ' : ',';

  // Returns [text, precedence] for a node.
  function print(node, isRoot) {
    if (node === null || typeof node !== 'object') throw invalid('a node must be an object');
    switch (node.type) {
      case 'num': {
        const text = numberText(node);
        return [text, text.startsWith('-') ? UNARY : ATOM];
      }
      case 'var':
        return [identifier(node.name, 'a variable name'), ATOM];
      case 'call': {
        if (!Array.isArray(node.args)) throw invalid('call args must be an array');
        const args = node.args.map((arg) => print(arg, false)[0]);
        return [`${identifier(node.name, 'a function name')}(${args.join(comma)})`, ATOM];
      }
      case 'unary': {
        if (node.op !== '-') throw invalid(`unknown unary operator ${String(node.op)}`);
        const [text, precedence] = print(node.arg, false);
        const parenthesise = full ? precedence < ATOM : precedence < UNARY;
        return [`-${parenthesise ? `(${text})` : text}`, UNARY];
      }
      case 'binary': {
        const precedence = BINARY_PRECEDENCE.get(node.op);
        if (precedence === undefined) throw invalid(`unknown binary operator ${String(node.op)}`);
        const [left, leftPrecedence] = print(node.left, false);
        const [right, rightPrecedence] = print(node.right, false);
        let parenthesiseLeft;
        let parenthesiseRight;
        if (full) {
          parenthesiseLeft = leftPrecedence < ATOM;
          parenthesiseRight = rightPrecedence < ATOM;
        } else if (node.op === '^') {
          parenthesiseLeft = leftPrecedence <= POWER;
          parenthesiseRight = rightPrecedence < UNARY;
        } else {
          parenthesiseLeft = leftPrecedence < precedence;
          parenthesiseRight = rightPrecedence <= precedence;
        }
        const l = parenthesiseLeft ? `(${left})` : left;
        const r = parenthesiseRight ? `(${right})` : right;
        return [`${l}${space}${node.op}${space}${r}`, precedence];
      }
      case 'def': {
        if (!isRoot) throw invalid('a definition can only be the root of the tree');
        if (!Array.isArray(node.params)) throw invalid('definition params must be an array');
        const params = node.params.map((p) => identifier(p, 'a parameter name'));
        const [body] = print(node.body, false);
        return [`${identifier(node.name, 'a function name')}(${params.join(comma)})${space}=${space}${body}`, DEFINITION];
      }
      default:
        throw invalid(`unknown node type ${String(node.type)}`);
    }
  }

  return print(ast, true)[0];
}

/**
 * Normalise `source`: parse it and print it again, dropping redundant
 * parentheses and fixing whitespace. Number literals are kept as written.
 * Syntax errors are thrown as the parser's TokenizeError / ParseError.
 */
export function prettyPrint(source, options) {
  if (typeof source !== 'string') throw new TypeError('source must be a string');
  return unparse(parse(source, { exact: true }), options);
}

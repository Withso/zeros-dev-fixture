// Pretty-printer: AST -> source text, with the fewest parentheses that still
// parse back to the same tree (parse(unparse(ast)) deep-equals ast).
//
// Binding strength used to decide where parentheses are needed:
//   1  + -        left-associative
//   2  * /        left-associative
//   3  unary - +  operand is a unary or power-level expression
//   4  ^          right-associative; the base must be an atom, the exponent may be unary
//   5  numbers, variables, calls, parenthesised expressions
//
// Number literals are printed as written (the `raw` text the parser keeps), so
// 2.50 stays 2.50 and very long integers keep every digit. Hand-built nodes
// without `raw` use String(value).

import { CalcError } from './errors.mjs';
import { parseStatement } from './parser.mjs';

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BINARY_PREC = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4 };
const UNARY_PREC = 3;
const ATOM_PREC = 5;

function checkName(name, what) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) {
    throw new CalcError(`Invalid ${what} name ${JSON.stringify(name)}`);
  }
  return name;
}

function precedence(node) {
  switch (node?.type) {
    case 'binary':
      return Object.hasOwn(BINARY_PREC, node.op) ? BINARY_PREC[node.op] : ATOM_PREC;
    case 'unary':
      return UNARY_PREC;
    default:
      return ATOM_PREC;
  }
}

function isNegative(node) {
  return node.raw === undefined && (node.value < 0 || Object.is(node.value, -0));
}

/**
 * Converts an AST (from parse or parseStatement) back to source text.
 * Options: { compact: true } omits the spaces around operators and after commas.
 */
export function unparse(ast, options = {}) {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('Expected options to be an object');
  }
  const gap = options.compact ? '' : ' ';
  const comma = options.compact ? ',' : ', ';

  const wrap = (node, needed) => (needed ? `(${print(node)})` : print(node));

  function print(node) {
    switch (node?.type) {
      case 'num': {
        if (typeof node.raw === 'string') return node.raw;
        if (typeof node.value !== 'number' || !Number.isFinite(node.value)) {
          throw new CalcError('Cannot print a number node whose value is not a finite number');
        }
        return isNegative(node) ? `(${node.value})` : String(node.value);
      }
      case 'var':
        return checkName(node.name, 'variable');
      case 'unary': {
        if (node.op !== '-' && node.op !== '+') throw new CalcError(`Unknown operator "${node.op}"`);
        return node.op + wrap(node.arg, precedence(node.arg) < UNARY_PREC);
      }
      case 'binary': {
        if (!Object.hasOwn(BINARY_PREC, node.op)) throw new CalcError(`Unknown operator "${node.op}"`);
        const p = BINARY_PREC[node.op];
        let left;
        let right;
        if (node.op === '^') {
          left = wrap(node.left, precedence(node.left) <= p); // base must be an atom
          right = wrap(node.right, precedence(node.right) < UNARY_PREC); // exponent may be unary or ^
        } else {
          left = wrap(node.left, precedence(node.left) < p);
          right = wrap(node.right, precedence(node.right) <= p); // left-associative: keep a - (b - c)
        }
        return `${left}${gap}${node.op}${gap}${right}`;
      }
      case 'call':
        return `${checkName(node.name, 'function')}(${node.args.map(print).join(comma)})`;
      case 'define': {
        const params = node.params.map((p) => checkName(p, 'parameter')).join(comma);
        return `${checkName(node.name, 'function')}(${params})${gap}=${gap}${print(node.body)}`;
      }
    }
    throw new CalcError('Invalid expression tree');
  }

  return print(ast);
}

/** Parses an expression or definition and prints it back in normalized form. */
export function prettify(src, options = {}) {
  return unparse(parseStatement(src), options);
}

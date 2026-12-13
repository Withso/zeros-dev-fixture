// Pretty-printer: turns an AST back into source text.
//
// The output uses the fewest parentheses that still parse back to the same AST
// (so `format(parse(text))` normalises spacing and drops redundant
// parentheses), and evaluates to the same value as the original.
//
// Precedence levels, loosest to tightest:
//   1 + -    2 * /    3 unary    4 ^    5 primary (number, variable, call)
import { parse } from './parser.mjs';

const BINARY_LEVEL = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4 };
const UNARY_LEVEL = 3;
const PRIMARY_LEVEL = 5;

function level(node) {
  switch (node?.type) {
    case 'binary': {
      const l = BINARY_LEVEL[node.op];
      if (l === undefined) throw new TypeError(`Cannot format unknown operator "${node.op}"`);
      return l;
    }
    case 'unary':
      return UNARY_LEVEL;
    case 'num':
    case 'var':
    case 'call':
      return PRIMARY_LEVEL;
    default:
      throw new TypeError(`Cannot format node of type "${node?.type}"`);
  }
}

// Formats an AST as source text. Options: `compact: true` drops the spaces
// around operators and after commas ("1+2*3", "f(x,y)=x").
export function format(ast, { compact = false } = {}) {
  const space = compact ? '' : ' ';
  const comma = compact ? ',' : ', ';

  const go = (node) => {
    switch (node?.type) {
      case 'num':
        return node.raw ?? String(node.value);
      case 'var':
        return node.name;
      case 'unary':
        return `${node.op}${wrap(node.operand, level(node.operand) < UNARY_LEVEL)}`;
      case 'call':
        return `${node.name}(${node.args.map(go).join(comma)})`;
      case 'def':
        return `${node.name}(${node.params.join(comma)})${space}=${space}${go(node.body)}`;
      case 'binary': {
        const own = level(node);
        // `^` takes a primary on its left and a (possibly signed) power on its
        // right; the other operators are left-associative.
        const parenLeft = node.op === '^' ? level(node.left) < PRIMARY_LEVEL : level(node.left) < own;
        const parenRight = node.op === '^' ? level(node.right) < UNARY_LEVEL : level(node.right) <= own;
        return `${wrap(node.left, parenLeft)}${space}${node.op}${space}${wrap(node.right, parenRight)}`;
      }
      default:
        throw new TypeError(`Cannot format node of type "${node?.type}"`);
    }
  };
  const wrap = (node, parens) => (parens ? `(${go(node)})` : go(node));

  return go(ast);
}

// Parses source text and formats it again: normalises spacing and parentheses.
export function formatSource(source, options) {
  return format(parse(source, { raw: true }), options);
}

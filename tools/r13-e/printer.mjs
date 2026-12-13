// Pretty-printer: turns a syntax tree back into canonical source text.
//
// The output uses the fewest parentheses that still parse back to the same tree, so
// redundant parentheses disappear and needed ones stay:
//
//   (1 + 2) * 3   stays        2 ^ (3 ^ 2)   becomes  2 ^ 3 ^ 2
//   1 - (2 - 3)   stays        (1 - 2) - 3   becomes  1 - 2 - 3
//   (-2) ^ 2      stays        -(2 ^ 2)      becomes  -2 ^ 2
//
// A unary sign applied to another unary sign is parenthesized for readability: -(-3).

// Binding strength of each kind of node. Binary + - * / use their own levels; the rest
// follow the grammar in parser.mjs.
const BINARY = { '+': 1, '-': 1, '*': 2, '/': 2 };
const UNARY = 3;
const POWER = 4;
const PRIMARY = 5;

const isNegativeNumber = (node) => node.text === undefined && (node.value < 0 || Object.is(node.value, -0));

function precedence(node) {
  switch (node?.type) {
    case 'num':
      return isNegativeNumber(node) ? UNARY : PRIMARY;
    case 'var':
    case 'call':
      return PRIMARY;
    case 'unary':
      return UNARY;
    case 'binary':
      if (node.op === '^') return POWER;
      if (Object.hasOwn(BINARY, node.op)) return BINARY[node.op];
      throw new TypeError(`unknown operator '${node.op}'`);
    default:
      throw new TypeError('invalid AST node');
  }
}

function printNumber(node) {
  if (node.text !== undefined) return node.text; // kept by parse(src, { exact: true })
  if (typeof node.value !== 'number' || !Number.isFinite(node.value)) {
    throw new TypeError('num node needs a finite number value');
  }
  return Object.is(node.value, -0) ? '-0' : String(node.value);
}

function print(node, style) {
  const wrap = (child, needsParens) => (needsParens ? `(${print(child, style)})` : print(child, style));
  switch (node?.type) {
    case 'num':
      return printNumber(node);
    case 'var':
      return node.name;
    case 'call':
      return `${node.name}(${node.args.map((arg) => print(arg, style)).join(style.comma)})`;
    case 'unary':
      return `${node.op}${wrap(node.arg, precedence(node.arg) <= UNARY)}`;
    case 'binary': {
      const own = precedence(node);
      // ^ takes a primary on its left and a unary expression on its right; the other
      // operators are left-associative, so an equal-precedence right operand needs parentheses.
      const leftParens = node.op === '^' ? precedence(node.left) < PRIMARY : precedence(node.left) < own;
      const rightParens = node.op === '^' ? precedence(node.right) < UNARY : precedence(node.right) <= own;
      return `${wrap(node.left, leftParens)}${style.space}${node.op}${style.space}${wrap(node.right, rightParens)}`;
    }
    case 'def':
      return `${node.name}(${node.params.join(style.comma)})${style.space}=${style.space}${print(node.body, style)}`;
    default:
      throw new TypeError('invalid AST node');
  }
}

// unparse(tree, { spaces = true }): canonical text for a tree. With spaces: false the
// output is compact: 1+2*3, f(x,y)=x*y.
export function unparse(node, { spaces = true } = {}) {
  return print(node, { space: spaces ? ' ' : '', comma: spaces ? ', ' : ',' });
}

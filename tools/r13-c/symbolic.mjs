// Symbolic algebra on ASTs: simplification and differentiation.
//
//   simplify(ast)                 fold constants and apply algebraic identities
//   differentiate(ast, variable)  d/d(variable) of an expression, simplified
//   derivative(source, variable)  parse -> differentiate -> format (a string)
//
// Differentiation supports + - * /, ^ with an exponent that does not depend on
// the variable, unary signs, sin, cos and sqrt (with the chain rule). Anything
// else that depends on the variable (min, max, user functions, `a ^ x`) throws
// a CalcEvalError, because there is no closed form to return. Expressions that
// do not mention the variable differentiate to 0.
import { CalcEvalError } from './evaluator.mjs';
import { parse } from './parser.mjs';
import { format } from './printer.mjs';

// ------------------------------------------------------------------ helpers

const num = (value) => ({ type: 'num', value });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const isBinary = (n, op) => n.type === 'binary' && n.op === op;
const isNeg = (n) => n.type === 'unary' && n.op === '-';

// Numbers in an AST are never negative: -3 is unary minus applied to 3.
function constant(value) {
  return value < 0 ? { type: 'unary', op: '-', operand: num(-value) } : num(value === 0 ? 0 : value);
}

// The numeric value of a constant node (a number, possibly with unary signs).
function constValue(node) {
  if (node.type === 'num') return node.value;
  if (node.type === 'unary') {
    const inner = constValue(node.operand);
    if (inner !== undefined) return node.op === '-' ? -inner : inner;
  }
  return undefined;
}

// Structural equality, ignoring the `raw` literal text.
const same = (a, b) =>
  JSON.stringify(a, (k, v) => (k === 'raw' ? undefined : v)) === JSON.stringify(b, (k, v) => (k === 'raw' ? undefined : v));

export function dependsOn(node, name) {
  switch (node?.type) {
    case 'num':
      return false;
    case 'var':
      return node.name === name;
    case 'unary':
      return dependsOn(node.operand, name);
    case 'binary':
      return dependsOn(node.left, name) || dependsOn(node.right, name);
    case 'call':
      return node.args.some((a) => dependsOn(a, name));
    default:
      throw new TypeError(`Cannot analyse node of type "${node?.type}"`);
  }
}

// ------------------------------------------------- smart constructors
// Each builds a node and applies the cheap local simplifications, assuming its
// arguments are already simplified.

function fold(a, b, fn) {
  const x = constValue(a);
  const y = constValue(b);
  if (x === undefined || y === undefined) return undefined;
  const r = fn(x, y);
  return Number.isFinite(r) ? constant(r) : undefined;
}

function neg(a) {
  const c = constValue(a);
  if (c !== undefined) return constant(-c);
  if (isNeg(a)) return a.operand;
  return { type: 'unary', op: '-', operand: a };
}

function add(a, b) {
  const folded = fold(a, b, (x, y) => x + y);
  if (folded) return folded;
  if (constValue(a) === 0) return b;
  if (constValue(b) === 0) return a;
  if (same(a, b)) return mul(num(2), a);
  if (isNeg(b)) return sub(a, b.operand);
  if (isNeg(a)) return sub(b, a.operand);
  return bin('+', a, b);
}

function sub(a, b) {
  const folded = fold(a, b, (x, y) => x - y);
  if (folded) return folded;
  if (constValue(b) === 0) return a;
  if (constValue(a) === 0) return neg(b);
  if (same(a, b)) return num(0);
  if (isNeg(b)) return add(a, b.operand);
  return bin('-', a, b);
}

// Constants move to the front and products group to the left, so
// (2 * x) * 3 becomes 6 * x and a * (2 * b) becomes 2 * a * b.
function mul(a, b) {
  const folded = fold(a, b, (x, y) => x * y);
  if (folded) return folded;
  const ca = constValue(a);
  const cb = constValue(b);
  if (ca === 0 || cb === 0) return num(0);
  if (ca === 1) return b;
  if (cb === 1) return a;
  if (cb !== undefined) return mul(b, a);
  if (ca === -1) return neg(b);
  if (ca !== undefined && isBinary(b, '*') && constValue(b.left) !== undefined) {
    return mul(constant(ca * constValue(b.left)), b.right);
  }
  if (isBinary(b, '*')) return mul(mul(a, b.left), b.right);
  return bin('*', a, b);
}

function div(a, b) {
  const cb = constValue(b);
  const folded = cb === 0 ? undefined : fold(a, b, (x, y) => x / y);
  if (folded) return folded;
  if (cb === 1) return a;
  if (constValue(a) === 0 && cb !== undefined && cb !== 0) return num(0);
  return bin('/', a, b);
}

function pow(a, b) {
  const cb = constValue(b);
  if (cb === 0) return num(1);
  if (cb === 1) return a;
  if (constValue(a) === 1) return num(1);
  const folded = fold(a, b, (x, y) => x ** y);
  if (folded) return folded;
  return bin('^', a, b);
}

// --------------------------------------------------------------- simplify

export function simplify(ast) {
  switch (ast?.type) {
    case 'num':
    case 'var':
      return ast;
    case 'unary': {
      const operand = simplify(ast.operand);
      return ast.op === '-' ? neg(operand) : operand;
    }
    case 'call':
      return { ...ast, args: ast.args.map(simplify) };
    case 'def':
      return { ...ast, body: simplify(ast.body) };
    case 'binary': {
      const l = simplify(ast.left);
      const r = simplify(ast.right);
      switch (ast.op) {
        case '+': return add(l, r);
        case '-': return sub(l, r);
        case '*': return mul(l, r);
        case '/': return div(l, r);
        case '^': return pow(l, r);
        default: throw new TypeError(`Cannot simplify unknown operator "${ast.op}"`);
      }
    }
    default:
      throw new TypeError(`Cannot simplify node of type "${ast?.type}"`);
  }
}

// -------------------------------------------------------- differentiation

export function differentiate(ast, variable = 'x') {
  if (typeof variable !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) {
    throw new TypeError('variable must be an identifier');
  }
  if (ast?.type === 'def') {
    throw new TypeError('Cannot differentiate a function definition; differentiate its body');
  }

  const d = (n) => {
    if (!dependsOn(n, variable)) return num(0);
    switch (n.type) {
      case 'var':
        return num(1);
      case 'unary':
        return n.op === '-' ? neg(d(n.operand)) : d(n.operand);
      case 'binary': {
        const { left: l, right: r } = n;
        switch (n.op) {
          case '+': return add(d(l), d(r));
          case '-': return sub(d(l), d(r));
          case '*': return add(mul(d(l), r), mul(l, d(r)));
          case '/':
            if (!dependsOn(r, variable)) return div(d(l), r);
            return div(sub(mul(d(l), r), mul(l, d(r))), pow(r, num(2)));
          case '^':
            if (dependsOn(r, variable)) {
              throw new CalcEvalError(`Cannot differentiate a power whose exponent depends on "${variable}"`);
            }
            return mul(mul(r, pow(l, sub(r, num(1)))), d(l));
          default:
            throw new TypeError(`Cannot differentiate unknown operator "${n.op}"`);
        }
      }
      case 'call': {
        const [arg] = n.args;
        if (['sin', 'cos', 'sqrt'].includes(n.name) && n.args.length !== 1) {
          throw new CalcEvalError(`Function "${n.name}" expects 1 argument but got ${n.args.length}`);
        }
        switch (n.name) {
          case 'sin':
            return mul({ type: 'call', name: 'cos', args: [arg] }, d(arg));
          case 'cos':
            return neg(mul({ type: 'call', name: 'sin', args: [arg] }, d(arg)));
          case 'sqrt':
            return div(d(arg), mul(num(2), { type: 'call', name: 'sqrt', args: [arg] }));
          default:
            throw new CalcEvalError(`Cannot differentiate function "${n.name}"`);
        }
      }
      default:
        throw new TypeError(`Cannot differentiate node of type "${n?.type}"`);
    }
  };

  // Simplify first so shapes like (x + 0) * 1 differentiate cleanly.
  return d(simplify(ast));
}

// Differentiates source text and returns the result as source text.
export function derivative(source, variable = 'x', options) {
  return format(differentiate(parse(source), variable), options);
}

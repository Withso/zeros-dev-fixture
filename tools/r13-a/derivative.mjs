// Symbolic differentiation and algebraic simplification of ASTs.
//
//   simplify(ast)                  fold integer constants, drop identity terms
//   differentiate(ast, variable)   d/d(variable) as a simplified AST
//   derivative(src, variable)      the same, from and to source text
//
// Supported: numbers, variables (any other variable is a constant), unary + -,
// binary + - * / ^, sin, cos and sqrt. Powers need an exponent that does not
// contain the variable (there is no ln); min, max and user-defined functions
// can only appear in parts that do not depend on the variable.
//
// simplify() works like school algebra: x*0 becomes 0 even if x could not be
// evaluated, and it only folds integer arithmetic whose result is exact
// (2*3 -> 6, but 1/3 and 0.1+0.2 are left alone).

import { CalcError } from './errors.mjs';
import { parse } from './parser.mjs';
import { unparse } from './format.mjs';

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const num = (value) => ({ type: 'num', value });
const un = (op, arg) => ({ type: 'unary', op, arg });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });
const call = (name, ...args) => ({ type: 'call', name, args });

// A literal for n; negative numbers become a unary minus, as the parser would produce.
const lit = (n) => (n < 0 ? un('-', num(-n)) : num(n === 0 ? 0 : n));

// The value of a numeric literal (including -literal), or null if the node is not one.
function constantValue(node) {
  if (node.type === 'num') return node.value;
  if (node.type === 'unary' && node.op === '-' && node.arg.type === 'num') return -node.arg.value;
  return null;
}

const isInt = (n) => n !== null && Number.isSafeInteger(n);
const isNegation = (node) => node.type === 'unary' && node.op === '-';

// ---------------------------------------------------------------- simplify

function simplifyUnary(op, arg) {
  if (op === '+') return arg;
  if (arg.type === 'num' && arg.value === 0) return arg;
  if (isNegation(arg)) return arg.arg;
  return un('-', arg);
}

function fold(op, l, r) {
  switch (op) {
    case '+':
      return l + r;
    case '-':
      return l - r;
    case '*':
      return l * r;
    case '/':
      return r !== 0 && l % r === 0 ? l / r : null;
    case '^':
      return r >= 0 ? l ** r : null;
  }
  return null;
}

function simplifyBinary(op, l, r) {
  const lc = constantValue(l);
  const rc = constantValue(r);

  if (isInt(lc) && isInt(rc)) {
    const folded = fold(op, lc, rc);
    if (folded !== null && Number.isSafeInteger(folded)) return lit(folded);
  }

  switch (op) {
    case '+':
      if (lc === 0) return r;
      if (rc === 0) return l;
      if (isNegation(r)) return simplifyBinary('-', l, r.arg);
      if (isNegation(l) && lc === null) return simplifyBinary('-', r, l.arg);
      break;
    case '-':
      if (rc === 0) return l;
      if (lc === 0) return simplifyUnary('-', r);
      if (isNegation(r)) return simplifyBinary('+', l, r.arg);
      break;
    case '*':
      if (lc === 0 || rc === 0) return num(0);
      if (lc === 1) return r;
      if (rc === 1) return l;
      if (lc === -1) return simplifyUnary('-', r);
      if (rc === -1) return simplifyUnary('-', l);
      if (isNegation(l) && lc === null) return simplifyUnary('-', simplifyBinary('*', l.arg, r));
      if (isNegation(r) && rc === null) return simplifyUnary('-', simplifyBinary('*', l, r.arg));
      // c1 * (c2 * a) -> (c1 * c2) * a
      if (isInt(lc) && r.type === 'binary' && r.op === '*' && isInt(constantValue(r.left))) {
        return simplifyBinary('*', simplifyBinary('*', l, r.left), r.right);
      }
      break;
    case '/':
      if (rc === 1) return l;
      if (rc === -1) return simplifyUnary('-', l);
      if (lc === 0 && rc !== null && rc !== 0) return num(0);
      if (isNegation(l) && lc === null) return simplifyUnary('-', simplifyBinary('/', l.arg, r));
      if (isNegation(r) && rc === null) return simplifyUnary('-', simplifyBinary('/', l, r.arg));
      break;
    case '^':
      if (rc === 0) return num(1);
      if (rc === 1) return l;
      if (lc === 1) return num(1);
      break;
  }
  return bin(op, l, r);
}

/** Returns an equivalent, tidier AST. The input is not modified. */
export function simplify(ast) {
  switch (ast?.type) {
    case 'num':
    case 'var':
      return ast;
    case 'unary':
      return simplifyUnary(ast.op, simplify(ast.arg));
    case 'binary':
      return simplifyBinary(ast.op, simplify(ast.left), simplify(ast.right));
    case 'call':
      return { ...ast, args: ast.args.map(simplify) };
    case 'define':
      return { ...ast, body: simplify(ast.body) };
  }
  throw new CalcError('Invalid expression tree');
}

// ------------------------------------------------------------ differentiate

function contains(node, variable) {
  switch (node?.type) {
    case 'num':
      return false;
    case 'var':
      return node.name === variable;
    case 'unary':
      return contains(node.arg, variable);
    case 'binary':
      return contains(node.left, variable) || contains(node.right, variable);
    case 'call':
      return node.args.some((arg) => contains(arg, variable));
  }
  throw new CalcError('Invalid expression tree');
}

function diff(node, v) {
  if (node?.type === 'define') throw new CalcError('Cannot differentiate a function definition');
  if (!contains(node, v)) return num(0);

  switch (node.type) {
    case 'var':
      return num(1);
    case 'unary':
      return node.op === '-' ? un('-', diff(node.arg, v)) : diff(node.arg, v);
    case 'binary': {
      const { op, left: l, right: r } = node;
      switch (op) {
        case '+':
        case '-':
          return bin(op, diff(l, v), diff(r, v));
        case '*':
          return bin('+', bin('*', diff(l, v), r), bin('*', l, diff(r, v)));
        case '/':
          if (!contains(r, v)) return bin('/', diff(l, v), r);
          return bin('/', bin('-', bin('*', diff(l, v), r), bin('*', l, diff(r, v))), bin('^', r, num(2)));
        case '^':
          if (contains(r, v)) {
            throw new CalcError(
              `Cannot differentiate "${unparse(node)}" with respect to "${v}": the exponent depends on "${v}" (ln is not available)`,
            );
          }
          // d(l^r) = r * l^(r - 1) * d(l)
          return bin('*', bin('*', r, bin('^', l, bin('-', r, num(1)))), diff(l, v));
      }
      throw new CalcError(`Unknown operator "${op}"`);
    }
    case 'call': {
      const { name, args } = node;
      if (name !== 'sin' && name !== 'cos' && name !== 'sqrt') {
        throw new CalcError(`Cannot differentiate a call to "${name}"`);
      }
      if (args.length !== 1) {
        throw new CalcError(`Function "${name}" expects 1 argument but got ${args.length}`);
      }
      const [u] = args;
      if (name === 'sin') return bin('*', call('cos', u), diff(u, v));
      if (name === 'cos') return bin('*', un('-', call('sin', u)), diff(u, v));
      return bin('/', diff(u, v), bin('*', num(2), call('sqrt', u)));
    }
  }
  throw new CalcError('Invalid expression tree');
}

/** d(ast)/d(variable) as a simplified AST. */
export function differentiate(ast, variable = 'x') {
  if (typeof variable !== 'string' || !NAME_RE.test(variable)) {
    throw new CalcError(`Invalid variable name ${JSON.stringify(variable)}`);
  }
  return simplify(diff(ast, variable));
}

/** Differentiates an expression given as text and returns the result as text. */
export function derivative(src, variable = 'x', options = {}) {
  return unparse(differentiate(parse(src), variable), options);
}

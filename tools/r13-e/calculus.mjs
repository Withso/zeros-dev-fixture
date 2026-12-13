// Symbolic simplification and differentiation of syntax trees.
//
// simplify(tree) rewrites a tree with exact constant folding and algebraic identities
// (x + 0 -> x, 1 * x -> x, 2 * (3 * x) -> 6 * x, ...). differentiate(tree, variable) returns
// the simplified derivative. Both return trees in the parser's own shape, so unparse() can
// print them and parse() reads the text back to the same tree.
//
// Differentiation supports + - * / unary signs, ^ with an exponent that does not contain the
// variable, and sin, cos and sqrt. Anything else that depends on the variable (min, max,
// user-defined functions, a variable exponent) throws DifferentiationError.

import { DifferentiationError, CalcError } from './errors.mjs';
import { Fraction, FractionError } from './fraction.mjs';
import { evaluate } from './evaluator.mjs';

const raw = (op, left, right) => ({ type: 'binary', op, left, right });
const rawNeg = (arg) => ({ type: 'unary', op: '-', arg });

// A num node for a non-negative BigInt; keeps the digits as text when a double would lose them.
function numNode(n) {
  const value = Number(n);
  return Number.isSafeInteger(value) ? { type: 'num', value } : { type: 'num', value, text: n.toString() };
}

const ZERO = numNode(0n);
const ONE = numNode(1n);
const TWO = numNode(2n);

// ---- exact constants ------------------------------------------------------------------

// Closed expressions (no variables or calls) are constants and are folded with Fractions.
function isClosed(node) {
  switch (node.type) {
    case 'num':
      return true;
    case 'unary':
      return isClosed(node.arg);
    case 'binary':
      return isClosed(node.left) && isClosed(node.right);
    default:
      return false;
  }
}

function constOf(node) {
  if (!isClosed(node)) return null;
  try {
    return evaluate(node, {}, new Map(), { exact: true });
  } catch (e) {
    if (e instanceof CalcError) return null; // e.g. 1/0 stays unevaluated
    throw e;
  }
}

// The decimal text of a positive non-integer Fraction whose denominator is 2^a * 5^b, else null.
function terminatingDecimal(f) {
  let rest = f.den;
  let twos = 0n;
  let fives = 0n;
  while (rest % 2n === 0n) {
    rest /= 2n;
    twos++;
  }
  while (rest % 5n === 0n) {
    rest /= 5n;
    fives++;
  }
  if (rest !== 1n) return null;
  const places = Number(twos > fives ? twos : fives);
  const digits = ((f.num * 10n ** BigInt(places)) / f.den).toString().padStart(places + 1, '0');
  return `${digits.slice(0, digits.length - places)}.${digits.slice(digits.length - places).replace(/0+$/, '')}`;
}

// The tree the parser would produce for this value: 3, -3, 0.25, 1/3, -(1/3).
function fromFraction(f) {
  const negative = f.num < 0n;
  const magnitude = negative ? f.neg() : f;
  let node;
  if (magnitude.den === 1n) {
    node = numNode(magnitude.num);
  } else {
    const text = terminatingDecimal(magnitude);
    if (text === null) {
      node = raw('/', numNode(magnitude.num), numNode(magnitude.den));
    } else {
      const value = Number(text);
      node = String(value) === text ? { type: 'num', value } : { type: 'num', value, text };
    }
  }
  return negative ? rawNeg(node) : node;
}

const isZero = (c) => c !== null && c.num === 0n;
const isOne = (c) => c !== null && c.num === 1n && c.den === 1n;
const isMinusOne = (c) => c !== null && c.num === -1n && c.den === 1n;
const isNeg = (node) => node.type === 'unary' && node.op === '-';

// ---- smart constructors: build a node, applying local simplifications ----------------

function neg(a) {
  const c = constOf(a);
  if (c) return fromFraction(c.neg());
  if (isNeg(a)) return a.arg;
  if (a.type === 'binary' && a.op === '*' && constOf(a.left)) {
    return mul(fromFraction(constOf(a.left).neg()), a.right); // -(c * y) -> (-c) * y
  }
  return rawNeg(a);
}

function add(a, b) {
  const ca = constOf(a);
  const cb = constOf(b);
  if (ca && cb) return fromFraction(ca.add(cb));
  if (isZero(ca)) return b;
  if (isZero(cb)) return a;
  if (isNeg(b)) return sub(a, b.arg);
  return raw('+', a, b);
}

function sub(a, b) {
  const ca = constOf(a);
  const cb = constOf(b);
  if (ca && cb) return fromFraction(ca.sub(cb));
  if (isZero(cb)) return a;
  if (isZero(ca)) return neg(b);
  if (isNeg(b)) return add(a, b.arg);
  return raw('-', a, b);
}

function mul(a, b) {
  const ca = constOf(a);
  const cb = constOf(b);
  if (ca && cb) return fromFraction(ca.mul(cb));
  if (isZero(ca) || isZero(cb)) return ZERO;
  if (isOne(ca)) return b;
  if (isOne(cb)) return a;
  if (isMinusOne(ca)) return neg(b);
  if (isMinusOne(cb)) return neg(a);
  if (cb) return mul(b, a); // constants go on the left
  if (ca) {
    if (isNeg(b)) return mul(fromFraction(ca.neg()), b.arg);
    if (b.type === 'binary' && b.op === '*' && constOf(b.left)) {
      return mul(fromFraction(ca.mul(constOf(b.left))), b.right);
    }
  }
  return raw('*', a, b);
}

function div(a, b) {
  const ca = constOf(a);
  const cb = constOf(b);
  if (cb && cb.num === 0n) return raw('/', a, b); // leave division by zero for the evaluator
  if (ca && cb) return fromFraction(ca.div(cb));
  if (isOne(cb)) return a;
  if (isMinusOne(cb)) return neg(a);
  if (isZero(ca)) return ZERO;
  if (cb && a.type === 'binary' && a.op === '*' && constOf(a.left)) {
    return mul(fromFraction(constOf(a.left).div(cb)), a.right); // (c1 * y) / c2 -> (c1 / c2) * y
  }
  return raw('/', a, b);
}

function pow(a, b) {
  const ca = constOf(a);
  const cb = constOf(b);
  if (ca && cb) {
    try {
      return fromFraction(ca.pow(cb));
    } catch (e) {
      if (e instanceof FractionError) return raw('^', a, b); // no exact answer: keep it symbolic
      throw e;
    }
  }
  if (isZero(cb)) return ONE;
  if (isOne(cb)) return a;
  if (isOne(ca)) return ONE;
  return raw('^', a, b);
}

// ---- simplify -------------------------------------------------------------------------

function pass(node) {
  switch (node?.type) {
    case 'num':
      return node.text === undefined && (node.value < 0 || Object.is(node.value, -0)) ? fromFraction(Fraction.from(node.value)) : node;
    case 'var':
      return node;
    case 'unary': {
      const arg = pass(node.arg);
      return node.op === '-' ? neg(arg) : arg;
    }
    case 'binary': {
      const left = pass(node.left);
      const right = pass(node.right);
      switch (node.op) {
        case '+':
          return add(left, right);
        case '-':
          return sub(left, right);
        case '*':
          return mul(left, right);
        case '/':
          return div(left, right);
        case '^':
          return pow(left, right);
        default:
          throw new TypeError(`unknown operator '${node.op}'`);
      }
    }
    case 'call':
      return { type: 'call', name: node.name, args: node.args.map(pass) };
    default:
      throw new TypeError('invalid AST node');
  }
}

export function simplify(node) {
  let current = node;
  for (let i = 0; i < 10; i++) {
    const next = pass(current);
    if (JSON.stringify(next) === JSON.stringify(current)) return next;
    current = next;
  }
  return current;
}

// ---- differentiate --------------------------------------------------------------------

function dependsOn(node, variable) {
  switch (node.type) {
    case 'num':
      return false;
    case 'var':
      return node.name === variable;
    case 'unary':
      return dependsOn(node.arg, variable);
    case 'binary':
      return dependsOn(node.left, variable) || dependsOn(node.right, variable);
    case 'call':
      return node.args.some((arg) => dependsOn(arg, variable));
    default:
      throw new TypeError('invalid AST node');
  }
}

function d(node, v) {
  if (!dependsOn(node, v)) return ZERO;
  switch (node.type) {
    case 'var':
      return ONE;
    case 'unary':
      return node.op === '-' ? neg(d(node.arg, v)) : d(node.arg, v);
    case 'binary': {
      const { op, left: a, right: b } = node;
      switch (op) {
        case '+':
          return add(d(a, v), d(b, v));
        case '-':
          return sub(d(a, v), d(b, v));
        case '*':
          return add(mul(d(a, v), b), mul(a, d(b, v)));
        case '/':
          if (!dependsOn(b, v)) return div(d(a, v), b);
          if (!dependsOn(a, v)) return neg(div(mul(a, d(b, v)), pow(b, TWO)));
          return div(sub(mul(d(a, v), b), mul(a, d(b, v))), pow(b, TWO));
        case '^':
          if (dependsOn(b, v)) {
            throw new DifferentiationError(`cannot differentiate a power with '${v}' in the exponent`);
          }
          return mul(mul(b, pow(a, sub(b, ONE))), d(a, v));
        default:
          throw new TypeError(`unknown operator '${op}'`);
      }
    }
    case 'call': {
      const known = { sin: 1, cos: 1, sqrt: 1 };
      if (!Object.hasOwn(known, node.name)) {
        throw new DifferentiationError(`cannot differentiate function '${node.name}'`);
      }
      if (node.args.length !== 1) {
        throw new DifferentiationError(`${node.name} expects 1 argument but got ${node.args.length}`);
      }
      const [u] = node.args;
      const call = (name) => ({ type: 'call', name, args: [u] });
      if (node.name === 'sin') return mul(call('cos'), d(u, v));
      if (node.name === 'cos') return neg(mul(call('sin'), d(u, v)));
      return div(d(u, v), mul(TWO, call('sqrt')));
    }
    default:
      throw new TypeError('invalid AST node');
  }
}

// The simplified derivative of `node` with respect to `variable` (default 'x').
export function differentiate(node, variable = 'x') {
  if (typeof variable !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) {
    throw new TypeError('variable must be an identifier name');
  }
  return simplify(d(simplify(node), variable));
}

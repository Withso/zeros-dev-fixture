// Symbolic algebra on ASTs: simplification and differentiation.
//
//   simplify(ast)                     AST    -> equivalent, smaller AST
//   differentiate(ast, variable, o)   AST    -> AST of d(ast)/d(variable)
//   derivative(source, variable, o)   source -> source text of the derivative
//
// Simplification is exact: it only folds integers (so `0.1 + 0.2` is left
// alone rather than turned into 0.30000000000000004), keeps `a / b` when it
// does not divide evenly (reduced to lowest terms) and never folds a division
// by zero. It applies these rules:
//   - integer constants are folded: + - * and ^ (with a non-negative exponent)
//     when the result is a safe integer, / when it reduces;
//   - identities: x+0, 0+x, x-0, x*1, 1*x, x/1, x^1 are x; 0-x is -x;
//     x*0, 0*x, 0/x, 0^c (c > 0) are 0; x^0 and 1^x are 1; x-x is 0;
//     (a+b)-a is b, (a+b)-b is a, a-(a+b) is -b, (a-b)+b is a;
//   - signs: --x is x, a+-b is a-b, a--b is a+b, -a+b is b-a, a minus sign
//     inside a product or quotient moves out front (`(-a)*b` is `-(a*b)`),
//     and a constant factor moves to the front (`x*2` is `2*x`);
//   - constant factors merge: `2*(3*x)` is `6*x`;
//   - sqrt of a perfect square, sin(0) and cos(0) are folded.
// Like any algebra system it treats `x*0` as 0 even if x would have been an
// error, and `0/x` as 0. A negative integer is written as a unary minus on a
// number, exactly as the parser writes it, so the result always parses back to
// itself.
//
// Differentiation supports numbers, variables, + - * /, unary minus, powers
// with an exponent that does not depend on the variable (`x^n`, `(x+1)^3`),
// and the functions sin, cos and sqrt, with the product, quotient and chain
// rules. Every other variable is a constant. It does not support an exponent
// that depends on the variable (there is no `ln`), min, max, or user-defined
// functions; those throw a DifferentiationError (unless the call does not
// involve the variable, in which case its derivative is 0).

import { isDeepStrictEqual } from 'node:util';
import { CalcError } from './lexer.mjs';
import { parse } from './parser.mjs';
import { unparse } from './printer.mjs';

export class DifferentiationError extends CalcError {}

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const num = (value) => ({ type: 'num', value });
const variable = (name) => ({ type: 'var', name });
const unary = (arg) => ({ type: 'unary', op: '-', arg });
const binary = (op, left, right) => ({ type: 'binary', op, left, right });
const call = (name, args) => ({ type: 'call', name, args });

function invalid(message) {
  return new TypeError(`Invalid AST: ${message}`);
}

// --- simplification --------------------------------------------------------

/** The integer a node stands for (`3`, or `-3` written as a unary minus), else undefined. */
function constantValue(node) {
  if (node.type === 'num' && Number.isSafeInteger(node.value)) return node.value;
  if (node.type === 'unary' && node.arg.type === 'num' && Number.isSafeInteger(node.arg.value)) {
    return -node.arg.value;
  }
  return undefined;
}

/** A node for an integer, written the way the parser writes it. */
function makeConstant(value) {
  return value < 0 ? unary(num(-value)) : num(value === 0 ? 0 : value);
}

function gcd(a, b) {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}

function makeNegation(arg) {
  const c = constantValue(arg);
  if (c !== undefined) return makeConstant(-c);
  return arg.type === 'unary' ? arg.arg : unary(arg);
}

function makeSum(left, right) {
  const cl = constantValue(left);
  const cr = constantValue(right);
  if (cl !== undefined && cr !== undefined && Number.isSafeInteger(cl + cr)) return makeConstant(cl + cr);
  if (cl === 0) return right;
  if (cr === 0) return left;
  if (right.type === 'unary') return makeDifference(left, right.arg);
  if (left.type === 'unary') return makeDifference(right, left.arg);
  // Cancellation: (a - b) + b = a.
  if (left.type === 'binary' && left.op === '-' && isDeepStrictEqual(left.right, right)) return left.left;
  return binary('+', left, right);
}

function makeDifference(left, right) {
  const cl = constantValue(left);
  const cr = constantValue(right);
  if (cl !== undefined && cr !== undefined && Number.isSafeInteger(cl - cr)) return makeConstant(cl - cr);
  if (cr === 0) return left;
  if (cl === 0) return makeNegation(right);
  if (right.type === 'unary') return makeSum(left, right.arg);
  if (isDeepStrictEqual(left, right)) return num(0);
  // Cancellation: (a + b) - a = b, (a + b) - b = a, a - (a + b) = -b, a - (b + a) = -b.
  if (left.type === 'binary' && left.op === '+') {
    if (isDeepStrictEqual(left.left, right)) return left.right;
    if (isDeepStrictEqual(left.right, right)) return left.left;
  }
  if (right.type === 'binary' && right.op === '+') {
    if (isDeepStrictEqual(right.left, left)) return makeNegation(right.right);
    if (isDeepStrictEqual(right.right, left)) return makeNegation(right.left);
  }
  return binary('-', left, right);
}

function makeProduct(left, right) {
  const cl = constantValue(left);
  const cr = constantValue(right);
  if (cl !== undefined && cr !== undefined && Number.isSafeInteger(cl * cr)) return makeConstant(cl * cr);
  if (cl === 0 || cr === 0) return num(0);
  if (cl === 1) return right;
  if (cr === 1) return left;
  if (cl === -1) return makeNegation(right);
  if (cr === -1) return makeNegation(left);
  if (left.type === 'unary' && cl === undefined) return makeNegation(makeProduct(left.arg, right));
  if (right.type === 'unary' && cr === undefined) return makeNegation(makeProduct(left, right.arg));
  if (cl === undefined && cr !== undefined) return makeProduct(right, left); // constant first
  if (cl !== undefined && right.type === 'binary' && right.op === '*') {
    const inner = constantValue(right.left);
    if (inner !== undefined && Number.isSafeInteger(cl * inner)) {
      return makeProduct(makeConstant(cl * inner), right.right); // c1 * (c2 * y) = (c1 c2) * y
    }
  }
  return binary('*', left, right);
}

function makeQuotient(left, right) {
  const cl = constantValue(left);
  const cr = constantValue(right);
  if (cr === 0) return binary('/', left, right); // keep a division by zero visible
  if (cl === 0) return num(0);
  if (cr === 1) return left;
  if (cr === -1) return makeNegation(left);
  if (cl !== undefined && cr !== undefined) {
    const g = gcd(Math.abs(cl), Math.abs(cr));
    let n = cl / g;
    let d = cr / g;
    if (d < 0) {
      n = -n;
      d = -d;
    }
    return d === 1 ? makeConstant(n) : binary('/', makeConstant(n), num(d));
  }
  if (left.type === 'unary' && cl === undefined) return makeNegation(makeQuotient(left.arg, right));
  if (right.type === 'unary' && cr === undefined) return makeNegation(makeQuotient(left, right.arg));
  return binary('/', left, right);
}

function makePower(base, exponent) {
  const cb = constantValue(base);
  const ce = constantValue(exponent);
  if (ce === 0) return num(1);
  if (ce === 1) return base;
  if (cb === 1) return num(1);
  if (cb === 0 && ce !== undefined && ce > 0) return num(0);
  if (cb !== undefined && ce !== undefined && ce > 0) {
    const value = cb ** ce;
    if (Number.isSafeInteger(value)) return makeConstant(value);
  }
  return binary('^', base, exponent);
}

function makeCall(name, args) {
  if (args.length === 1) {
    const c = constantValue(args[0]);
    if (name === 'sqrt' && c !== undefined && c >= 0) {
      const root = Math.sqrt(c);
      if (Number.isInteger(root) && root * root === c) return makeConstant(root);
    }
    if (name === 'sin' && c === 0) return num(0);
    if (name === 'cos' && c === 0) return num(1);
  }
  return call(name, args);
}

function simplifyOnce(node) {
  if (node === null || typeof node !== 'object') throw invalid('a node must be an object');
  switch (node.type) {
    case 'num':
      return { ...node };
    case 'var':
      return { ...node };
    case 'unary':
      if (node.op !== '-') throw invalid(`unknown unary operator ${String(node.op)}`);
      return makeNegation(simplifyOnce(node.arg));
    case 'binary': {
      const left = simplifyOnce(node.left);
      const right = simplifyOnce(node.right);
      switch (node.op) {
        case '+':
          return makeSum(left, right);
        case '-':
          return makeDifference(left, right);
        case '*':
          return makeProduct(left, right);
        case '/':
          return makeQuotient(left, right);
        case '^':
          return makePower(left, right);
        default:
          throw invalid(`unknown binary operator ${String(node.op)}`);
      }
    }
    case 'call':
      if (!Array.isArray(node.args)) throw invalid('call args must be an array');
      return makeCall(node.name, node.args.map(simplifyOnce));
    case 'def':
      return { ...node, body: simplifyOnce(node.body) };
    default:
      throw invalid(`unknown node type ${String(node.type)}`);
  }
}

/**
 * Return a simplified copy of `ast` (see the rules at the top of this file).
 * The input is not modified. Throws a TypeError for a malformed AST.
 *
 * One bottom-up pass is enough: each rule builds its result from operands that
 * are already simplified, and the rules call each other where a result can be
 * simplified further. So simplifying twice never changes anything (the tests
 * check that on random expressions).
 */
export function simplify(ast) {
  return simplifyOnce(ast);
}

// --- differentiation -------------------------------------------------------

function dependsOn(node, name) {
  switch (node.type) {
    case 'var':
      return node.name === name;
    case 'unary':
      return dependsOn(node.arg, name);
    case 'binary':
      return dependsOn(node.left, name) || dependsOn(node.right, name);
    case 'call':
      return node.args.some((arg) => dependsOn(arg, name));
    default:
      return false;
  }
}

function checkNode(node) {
  if (node === null || typeof node !== 'object') throw invalid('a node must be an object');
  switch (node.type) {
    case 'num':
    case 'var':
      return;
    case 'unary':
      if (node.op !== '-') throw invalid(`unknown unary operator ${String(node.op)}`);
      checkNode(node.arg);
      return;
    case 'binary':
      if (!['+', '-', '*', '/', '^'].includes(node.op)) {
        throw invalid(`unknown binary operator ${String(node.op)}`);
      }
      checkNode(node.left);
      checkNode(node.right);
      return;
    case 'call':
      if (!Array.isArray(node.args)) throw invalid('call args must be an array');
      node.args.forEach(checkNode);
      return;
    case 'def':
      return;
    default:
      throw invalid(`unknown node type ${String(node.type)}`);
  }
}

/**
 * The derivative of `ast` with respect to `variable` (default `x`) as an AST.
 * Options: `{ simplify: true }` (default) simplifies the result; `false`
 * returns the raw result of the differentiation rules.
 * Throws a DifferentiationError for what is not supported (see the top of this
 * file) and a TypeError for a malformed AST or an invalid variable name.
 */
export function differentiate(ast, variableName = 'x', { simplify: shouldSimplify = true } = {}) {
  if (typeof variableName !== 'string' || !IDENTIFIER_RE.test(variableName)) {
    throw new TypeError(`variable must be an identifier, got ${String(variableName)}`);
  }
  checkNode(ast);
  if (ast.type === 'def') {
    throw new DifferentiationError('Cannot differentiate a function definition; differentiate its body instead');
  }

  function d(node) {
    if (!dependsOn(node, variableName)) return num(0);
    switch (node.type) {
      case 'var':
        return num(1);
      case 'unary':
        return unary(d(node.arg));
      case 'binary': {
        const { op, left, right } = node;
        switch (op) {
          case '+':
          case '-':
            return binary(op, d(left), d(right));
          case '*':
            if (!dependsOn(left, variableName)) return binary('*', left, d(right));
            if (!dependsOn(right, variableName)) return binary('*', d(left), right);
            return binary('+', binary('*', d(left), right), binary('*', left, d(right)));
          case '/':
            if (!dependsOn(right, variableName)) return binary('/', d(left), right);
            return binary(
              '/',
              binary('-', binary('*', d(left), right), binary('*', left, d(right))),
              binary('^', right, num(2)),
            );
          default: // '^'
            if (dependsOn(right, variableName)) {
              throw new DifferentiationError(
                `Cannot differentiate a power whose exponent depends on '${variableName}' (only constant exponents are supported)`,
              );
            }
            // n * u^(n - 1) * u'
            return binary('*', binary('*', right, binary('^', left, binary('-', right, num(1)))), d(left));
        }
      }
      default: {
        // A call that involves the variable.
        const [arg] = node.args;
        if (!['sin', 'cos', 'sqrt'].includes(node.name)) {
          throw new DifferentiationError(
            `Cannot differentiate ${node.name}(): only sin, cos and sqrt are supported`,
          );
        }
        if (node.args.length !== 1) {
          throw new DifferentiationError(`${node.name}() takes exactly 1 argument, got ${node.args.length}`);
        }
        if (node.name === 'sin') return binary('*', call('cos', [arg]), d(arg));
        if (node.name === 'cos') return unary(binary('*', call('sin', [arg]), d(arg)));
        return binary('/', d(arg), binary('*', num(2), call('sqrt', [arg])));
      }
    }
  }

  const raw = d(ast);
  return shouldSimplify ? simplify(raw) : raw;
}

/**
 * Differentiate the expression `source` with respect to `variable` (default
 * `x`) and print the result. `options` may hold `simplify` (see
 * `differentiate`) and the printer's `style` and `spaces`.
 */
export function derivative(source, variableName = 'x', options = {}) {
  if (typeof source !== 'string') throw new TypeError('source must be a string');
  return unparse(differentiate(parse(source), variableName, options), options);
}

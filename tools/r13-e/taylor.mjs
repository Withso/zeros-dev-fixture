// Taylor series of an expression, computed by evaluating it on truncated power series:
// every operation works on coefficient arrays [c0, c1, ..., cN] of a series in (x - at), so
// no derivatives are formed and the cost is O(N^2) per operation, even for high orders.
//
//   taylor('sin(x)', { order: 5 })                    [0, 1, 0, -1/6, 0, 1/120]
//   taylor('1 / x', { at: 1, order: 3 })              [4, -6, 4, -1]   (powers of x)
//   taylor('1 / x', { at: 1, order: 3, centered: true })   [1, -1, 1, -1]   (powers of x - 1)
//
// Supported where the variable appears: + - * /, unary signs, powers with a constant exponent
// (integer or not), sin, cos and sqrt, nested freely. Any part that does not mention the
// variable is just evaluated, so constants, other variables from `vars` and any function,
// including user-defined ones, may appear there.
//
// Arguments of the wrong type throw TypeError and a bad order RangeError. An expression the method
// cannot expand, or a point where it is not analytic (a pole, sqrt(x) at 0), throws NumericError;
// evaluation errors in the constant parts, and sqrt of a negative number, are EvaluationErrors.

import { NumericError, EvaluationError } from './errors.mjs';
import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';
import { polyAdd, polyMultiply } from './polynomial.mjs';

const MAX_ORDER = 100;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

const mentions = (node, variable) => {
  switch (node.type) {
    case 'var': return node.name === variable;
    case 'unary': return mentions(node.arg, variable);
    case 'binary': return mentions(node.left, variable) || mentions(node.right, variable);
    case 'call': return node.args.some((arg) => mentions(arg, variable));
    default: return false;
  }
};

export function taylor(source, options = {}) {
  if (options === null || typeof options !== 'object') throw new TypeError('options must be an object');
  const { at = 0, order = 5, variable = 'x', vars = {}, functions = new Map(), centered = false } = options;
  if (typeof at !== 'number' || !Number.isFinite(at)) throw new TypeError('at must be a finite number');
  if (!Number.isInteger(order)) throw new TypeError('order must be an integer');
  if (order < 0 || order > MAX_ORDER) throw new RangeError(`order must be between 0 and ${MAX_ORDER}`);
  if (typeof variable !== 'string' || !IDENTIFIER.test(variable)) throw new TypeError('variable must be an identifier name');
  const tree = typeof source === 'string' ? parse(source) : source;
  if (tree === null || typeof tree !== 'object') throw new TypeError('source must be a string or a syntax tree');
  if (tree.type === 'def') throw new NumericError('cannot expand a function definition');

  const size = order + 1;
  const constant = (c) => [c, ...new Array(order).fill(0)];
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const subtract = (a, b) => a.map((v, i) => v - b[i]);
  const multiply = (a, b) => {
    const result = new Array(size).fill(0);
    for (let i = 0; i < size; i++) {
      if (a[i] === 0) continue;
      for (let j = 0; i + j < size; j++) result[i + j] += a[i] * b[j];
    }
    return result;
  };
  const reciprocal = (b) => {
    if (b[0] === 0) {
      throw new NumericError(`division by zero at ${variable} = ${at} (removable singularities such as sin(x) / x are not supported)`);
    }
    const r = new Array(size).fill(0);
    r[0] = 1 / b[0];
    for (let n = 1; n < size; n++) {
      let sum = 0;
      for (let k = 1; k <= n; k++) sum += b[k] * r[n - k];
      r[n] = -sum / b[0];
    }
    return r;
  };
  const integerPower = (a, p) => {
    let result = constant(1);
    let square = p < 0 ? reciprocal(a) : a;
    for (let e = Math.abs(p); e > 0; e = Math.floor(e / 2)) {
      if (e % 2 === 1) result = multiply(result, square);
      if (e > 1) square = multiply(square, square);
    }
    return result;
  };
  // f^p for a non-integer p by J.C.P. Miller's recurrence; needs f(at) > 0.
  const realPower = (f, p, label) => {
    if (f[0] < 0) throw new EvaluationError(`${label} is not a real number`);
    if (f[0] === 0) throw new NumericError(`${label} is not analytic at ${variable} = ${at}`);
    const g = new Array(size).fill(0);
    g[0] = f[0] ** p;
    for (let n = 1; n < size; n++) {
      let sum = 0;
      for (let k = 1; k <= n; k++) sum += (p * k - (n - k)) * f[k] * g[n - k];
      g[n] = sum / (n * f[0]);
    }
    return g;
  };
  const sinCos = (f) => {
    const s = new Array(size).fill(0);
    const c = new Array(size).fill(0);
    s[0] = Math.sin(f[0]);
    c[0] = Math.cos(f[0]);
    for (let n = 1; n < size; n++) {
      let ds = 0;
      let dc = 0;
      for (let k = 1; k <= n; k++) {
        ds += k * f[k] * c[n - k];
        dc += k * f[k] * s[n - k];
      }
      s[n] = ds / n;
      c[n] = -dc / n;
    }
    return { s, c };
  };

  const scope = { ...vars };
  const expand = (node) => {
    if (!mentions(node, variable)) {
      const value = evaluate(node, scope, functions);
      if (!Number.isFinite(value)) throw new NumericError(`a part of the expression is not finite: ${value}`);
      return constant(value);
    }
    switch (node.type) {
      case 'var': {
        const x = constant(at);
        if (order >= 1) x[1] = 1;
        return x;
      }
      case 'unary': {
        const arg = expand(node.arg);
        return node.op === '-' ? arg.map((v) => 0 - v) : arg;
      }
      case 'binary': {
        if (node.op === '^') {
          if (mentions(node.right, variable)) throw new NumericError(`cannot expand a power whose exponent contains '${variable}'`);
          const p = evaluate(node.right, scope, functions);
          const base = expand(node.left);
          return Number.isInteger(p) ? integerPower(base, p) : realPower(base, p, `${base[0]} ^ ${p}`);
        }
        const left = expand(node.left);
        const right = expand(node.right);
        if (node.op === '+') return add(left, right);
        if (node.op === '-') return subtract(left, right);
        if (node.op === '*') return multiply(left, right);
        return multiply(left, reciprocal(right));
      }
      default: {
        const arg = node.args.length === 1 ? expand(node.args[0]) : null;
        if (arg && node.name === 'sin') return sinCos(arg).s;
        if (arg && node.name === 'cos') return sinCos(arg).c;
        if (arg && node.name === 'sqrt') return realPower(arg, 0.5, `sqrt(${arg[0]})`);
        throw new NumericError(`cannot expand function '${node.name}' of '${variable}'; only sin, cos and sqrt are supported`);
      }
    }
  };

  const coefficients = expand(tree);
  if (!coefficients.every(Number.isFinite)) throw new NumericError('the series has a non-finite coefficient');
  const trimmed = polyAdd(coefficients, [0]); // drops trailing zeros and negative zeros
  if (centered || at === 0) return trimmed;
  // Powers of (x - at) into powers of x, by Horner's rule on polynomials.
  let result = [0];
  for (let k = trimmed.length - 1; k >= 0; k--) result = polyAdd(polyMultiply(result, [-at, 1]), [trimmed[k]]);
  return result;
}

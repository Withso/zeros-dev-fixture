// Exact mode: evaluates an AST with rational arithmetic (see rational.mjs).
//
// Every value is a Fraction, so 0.1 + 0.2 is exactly 3/10 and 1/3 * 3 is
// exactly 1. Differences from the floating-point evaluator:
//   - Number literals are read as exact decimals (0.1 is 1/10; use
//     `parse(src, { raw: true })` so very long literals keep every digit).
//   - `^` needs an integer exponent (negative exponents take the reciprocal).
//   - sqrt works only when the argument is a perfect square of a rational.
//   - sin and cos work only for 0; any other argument has no rational value.
//   - Results larger than MAX_BITS bits (numerator or denominator) are errors.
import { CalcEvalError, evaluateWith } from './evaluator.mjs';
import { Fraction, bitLength } from './rational.mjs';

export const MAX_BITS = 100_000;

function checkSize(f) {
  if (bitLength(f.num) > MAX_BITS || bitLength(f.den) > MAX_BITS) {
    throw new CalcEvalError('Result is too large for exact arithmetic');
  }
  return f;
}

// Floor of the square root of a non-negative BigInt (Newton's method).
function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt((bitLength(n) + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function exactSqrt(x) {
  if (x.sign < 0) throw new CalcEvalError(`sqrt(${x}) of a negative number is not a rational number`);
  const top = isqrt(x.num);
  const bottom = isqrt(x.den);
  if (top * top !== x.num || bottom * bottom !== x.den) {
    throw new CalcEvalError(`sqrt(${x}) is not a rational number`);
  }
  return new Fraction(top, bottom);
}

const zeroOnly = (name, value) => (x) => {
  if (x.sign !== 0) throw new CalcEvalError(`${name}(${x}) has no exact rational value`);
  return new Fraction(value);
};

export const exactArithmetic = {
  builtins: new Map([
    ['sin', [1, 1, zeroOnly('sin', 0n)]],
    ['cos', [1, 1, zeroOnly('cos', 1n)]],
    ['sqrt', [1, 1, exactSqrt]],
    ['min', [1, Infinity, (...xs) => xs.reduce((a, b) => (b.cmp(a) < 0 ? b : a))]],
    ['max', [1, Infinity, (...xs) => xs.reduce((a, b) => (b.cmp(a) > 0 ? b : a))]],
  ]),
  literal: (node) => Fraction.from(node.raw ?? String(node.value)),
  variable(name, v) {
    try {
      return Fraction.from(v);
    } catch {
      throw new CalcEvalError(`Variable "${name}" is not a rational number`);
    }
  },
  neg: (v) => v.neg(),
  add: (l, r) => checkSize(l.add(r)),
  sub: (l, r) => checkSize(l.sub(r)),
  mul: (l, r) => checkSize(l.mul(r)),
  div(l, r) {
    if (r.sign === 0) throw new CalcEvalError('Division by zero');
    return checkSize(l.div(r));
  },
  pow(l, r) {
    if (!r.isInteger) {
      throw new CalcEvalError(`Exponent ${r} is not an integer (exact mode needs integer exponents)`);
    }
    if (l.sign === 0 && r.sign < 0) throw new CalcEvalError('Division by zero');
    const magnitude = r.num < 0n ? -r.num : r.num;
    const base = Math.max(bitLength(l.num), bitLength(l.den));
    if (base > 1 && magnitude * BigInt(base - 1) > BigInt(MAX_BITS)) {
      throw new CalcEvalError('Result is too large for exact arithmetic');
    }
    return checkSize(l.pow(r.num));
  },
  finish: (result) => result,
};

// Evaluates an AST exactly. `vars` values may be Fractions, BigInts, finite
// numbers or fraction strings; the result is a Fraction (or undefined for a
// function definition). User functions are shared with the number evaluator.
export function evaluateExact(ast, vars = {}, functions = new Map()) {
  return evaluateWith(exactArithmetic, ast, vars, functions);
}

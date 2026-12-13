// Taylor series of calculator expressions.
//
//   format(taylor("sin(x)", { order: 5 }))                      // "x - x^3/6 + x^5/120"
//   format(taylor("1/x", { point: 2, order: 3 }))               // "1/2 - (x - 2)/4 + (x - 2)^2/8 - (x - 2)^3/16"
//
// The k-th coefficient is f^(k)(point) / k!, found by differentiating symbolically
// and evaluating at the point. Evaluation is exact (fractions) when the expression
// allows it; otherwise it is done in floating point and each value that is a simple
// fraction is recognized as one, so sin(x) still gives x^3/6 rather than 0.1666...
// Any other value is printed as a decimal rounded to 12 significant digits, and
// floating-point values below 1e-12 count as zero.

import { CalcError } from "./errors.mjs";
import { parse } from "./parser.mjs";
import { evaluate } from "./evaluator.mjs";
import { derivative } from "./derivative.mjs";
import { Rational } from "./rational.mjs";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const MAX_ORDER = 20;

const num = (value) => ({ type: "num", value });
const bigNum = (n) => ({ type: "num", value: Number(n), text: String(n) }); // text keeps every digit
const bin = (op, left, right) => ({ type: "bin", op, left, right });
const isZero = (node) => node.type === "num" && node.value === 0;

// f^(k)(point) as a Rational when it is a simple fraction, else a number.
function valueAt(ast, variable, point, vars, funcs) {
  const scope = Object.assign(Object.create(null), vars);
  scope[variable] = point;
  try {
    return evaluate(ast, scope, funcs, { exact: true });
  } catch (e) {
    if (!(e instanceof CalcError)) throw e;
  }
  const value = evaluate(ast, scope, funcs);
  if (!Number.isFinite(value)) {
    throw new CalcError(`Cannot expand: the expression is not finite at ${variable} = ${point}`);
  }
  return Rational.approximate(value) ?? value;
}

// Returns the Taylor polynomial of degree at most `order` around `point` as an AST.
// Options: variable ("x"), point (0), order (5, from 0 to 20), vars, funcs.
export function taylor(input, { variable = "x", point = 0, order = 5, vars = {}, funcs = {} } = {}) {
  if (typeof variable !== "string" || !IDENTIFIER.test(variable)) {
    throw new TypeError("expected a variable name");
  }
  if (typeof point !== "number" || !Number.isFinite(point)) {
    throw new TypeError("expected point to be a finite number");
  }
  if (!Number.isInteger(order) || order < 0 || order > MAX_ORDER) {
    throw new TypeError(`expected order to be an integer from 0 to ${MAX_ORDER}`);
  }
  let d = typeof input === "string" ? parse(input) : input;
  if (d?.type === "def") throw new CalcError("Expected an expression, not a definition");

  const x = { type: "var", name: variable };
  const shift = point === 0 ? x : point > 0 ? bin("-", x, num(point)) : bin("+", x, num(-point));
  const power = (k) => (k === 0 ? null : k === 1 ? shift : bin("^", shift, num(k)));

  let result = null;
  let factorial = 1n;
  for (let k = 0; k <= order; k++) {
    if (k > 0) {
      d = derivative(d, variable);
      if (isZero(d)) break; // every higher derivative is zero too
      factorial *= BigInt(k);
    }
    const value = valueAt(d, variable, point, vars, funcs);
    let coefficient = value instanceof Rational ? value.div(new Rational(factorial)) : value / Number(factorial);
    if (coefficient instanceof Rational && coefficient.sign === 0) continue; // includes values below 1e-12

    const negative = coefficient instanceof Rational ? coefficient.sign < 0 : coefficient < 0;
    const p = power(k);
    let term;
    if (coefficient instanceof Rational) {
      const top = negative ? -coefficient.num : coefficient.num;
      const numerator = p === null ? bigNum(top) : top === 1n ? p : { type: "bin", op: "*", left: bigNum(top), right: p };
      term = coefficient.den === 1n ? numerator : bin("/", numerator, bigNum(coefficient.den));
    } else {
      const magnitude = num(Number(Math.abs(coefficient).toPrecision(12)));
      term = p === null ? magnitude : bin("*", magnitude, p);
    }
    result = result === null
      ? negative ? { type: "neg", operand: term } : term
      : bin(negative ? "-" : "+", result, term);
  }
  return result ?? num(0);
}

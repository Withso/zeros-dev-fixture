// A small expression calculator: tokenizer -> recursive-descent parser -> evaluator.
//
// This module is the public entry point and re-exports the pieces:
//   errors.mjs     CalcError, TokenizeError, ParseError, EvaluationError, DifferentiationError, NumericError
//   lexer.mjs      tokenize
//   parser.mjs     parse (grammar documented there)
//   evaluator.mjs  evaluate, BUILTIN_FUNCTIONS
//   fraction.mjs   Fraction, FractionError (exact rational numbers)
//   printer.mjs    unparse (syntax tree -> canonical source text)
//   calculus.mjs   simplify, differentiate (symbolic, on syntax trees)
//   latex.mjs      toLatex (syntax tree -> LaTeX math)
//   numeric.mjs    integrate, findRoot, findRoots (numerical analysis)
//   taylor.mjs     taylor (Taylor series as polynomial coefficients)
//   ode.mjs        solveOde (ordinary differential equations and systems)
//   plot.mjs       plot (ASCII graphs of expressions)
//   units.mjs      convert, convertQuantity, dimensions, ... (unit conversion)
//   numtheory.mjs  gcd, lcm, factorial, isPrime, primeFactors, ... (exact integers)
//   regression.mjs covariance, correlation, linearRegression, polyFit (least-squares fits)
//   polynomial.mjs toPolynomial, polyMultiply, polyDivide, polyRoots, ... (polynomials as coefficient arrays)
//   bases.mjs      toBase, fromBase, parseInteger, bitAnd, ... (number bases and bitwise operations)
//   matrix.mjs     parseMatrix, determinant, inverse, solveLinear, ... (matrices)

import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';
import { unparse } from './printer.mjs';
import { differentiate } from './calculus.mjs';
import { toLatex } from './latex.mjs';
import { DifferentiationError } from './errors.mjs';

export { CalcError, TokenizeError, ParseError, EvaluationError, DifferentiationError, NumericError, UnitError, MatrixError, NumberTheoryError, BaseError, PolynomialError, RegressionError } from './errors.mjs';
export { tokenize } from './lexer.mjs';
export { parse } from './parser.mjs';
export { evaluate, BUILTIN_FUNCTIONS } from './evaluator.mjs';
export { Fraction, FractionError } from './fraction.mjs';
export { unparse } from './printer.mjs';
export { simplify, differentiate } from './calculus.mjs';
export { toLatex } from './latex.mjs';
export { integrate, findRoot, findRoots } from './numeric.mjs';
export { taylor } from './taylor.mjs';
export { solveOde } from './ode.mjs';
export { plot } from './plot.mjs';
export { parseMatrix, formatMatrix, identityMatrix, transpose, matrixAdd, matrixMultiply, determinant, inverse, solveLinear, rank } from './matrix.mjs';
export { covariance, correlation, linearRegression, polyFit, rSquared } from './regression.mjs';
export { toPolynomial, polyToString, polyEvaluate, polyAdd, polySubtract, polyMultiply, polyDivide, polyDerivative, polyIntegral, polyRoots } from './polynomial.mjs';
export { toBase, fromBase, parseInteger, toUnsigned, toSigned, bitAnd, bitOr, bitXor, bitNot, shiftLeft, shiftRight, popcount, bitLength } from './bases.mjs';
export { gcd, lcm, factorial, binomial, fibonacci, modPow, modInverse, isPrime, nextPrime, primeFactors, eulerPhi, primesUpTo } from './numtheory.mjs';
export { convert, convertQuantity, parseUnit, dimensions, compatible, unitCatalog } from './units.mjs';

// Pass { exact: true } for exact rational arithmetic: the result is a Fraction, not a number.
export function calculate(src, vars = {}, functions = new Map(), options = {}) {
  return evaluate(parse(src, options), vars, functions, options);
}

// Parses `src` and prints it back in canonical form: normalized spacing and only the
// parentheses that matter. Options: { spaces = true, exact = false }; with exact, number
// literals keep their original text.
export function format(src, options = {}) {
  return unparse(parse(src, options), options);
}

// The derivative of an expression as text, e.g. derivative('x^2 * sin(x)') is
// '2 * x * sin(x) + x ^ 2 * cos(x)'. `variable` defaults to 'x'; options: { spaces = true }.
export function derivative(src, variable = 'x', options = {}) {
  const tree = parse(src);
  if (tree.type === 'def') throw new DifferentiationError('cannot differentiate a function definition');
  return unparse(differentiate(tree, variable), options);
}

// LaTeX for an expression or function definition, e.g. latex('x^2 / (y + 1)') is
// '\\frac{x^{2}}{y + 1}'. Options: { autoSize = true, implicit = true, exact = false }.
export function latex(src, options = {}) {
  return toLatex(parse(src, options), options);
}

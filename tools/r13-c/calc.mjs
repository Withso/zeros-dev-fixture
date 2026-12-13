// Small expression calculator: lexer -> parser -> evaluator.
//
// This module is the public API; the pieces live in lexer.mjs, parser.mjs and
// evaluator.mjs (plus rational.mjs and exact.mjs for exact mode, printer.mjs
// for formatting, symbolic.mjs for simplify/differentiate,
// numeric.mjs for integration and root finding, plot.mjs for ASCII plots, matrix.mjs for exact matrices,
// units.mjs for unit conversion,
// numtheory.mjs for primes, factoring and modular arithmetic,
// polynomial.mjs for exact polynomials, regression.mjs for exact least-squares fits, bases.mjs for number bases and bit operations, cfrac.mjs for continued fractions, series.mjs for exact sums and recurrences, probability.mjs for exact distributions, logic.mjs for boolean logic, calendar.mjs for dates, numerals.mjs for Roman numerals and number words, graph.mjs for graph algorithms, finance.mjs for loans and interest, strings.mjs for string algorithms,
// complex.mjs for exact complex numbers) and are re-exported here unchanged.

import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';
import { evaluateExact } from './exact.mjs';

export { CalcSyntaxError, tokenize } from './lexer.mjs';
export { parse } from './parser.mjs';
export { CalcEvalError, BUILTINS, evaluate } from './evaluator.mjs';
export { Fraction } from './rational.mjs';
export { evaluateExact } from './exact.mjs';
export { format, formatSource } from './printer.mjs';
export { simplify, differentiate, derivative, dependsOn } from './symbolic.mjs';
export { integrate, bisect, newton, roots } from './numeric.mjs';
export { plot, sample } from './plot.mjs';
export { Matrix } from './matrix.mjs';
export { Unit, Quantity, UnitError, convert, dimensionName } from './units.mjs';
export * as numtheory from './numtheory.mjs';
export { Polynomial, PolynomialError } from './polynomial.mjs';
export { Complex, evaluateComplex, calculateComplex } from './complex.mjs';
export { Distribution } from './probability.mjs';
export { Graph, GraphError } from './graph.mjs';
export * as finance from './finance.mjs';
export * as strings from './strings.mjs';
export { FinanceError } from './finance.mjs';
export { toRoman, fromRoman, toWords, fromWords, ordinalWords, ordinalSuffix, formatGrouped } from './numerals.mjs';
export { CalDate, isLeapYear, daysInMonth, easter, calendarMonth } from './calendar.mjs';
export * as logic from './logic.mjs';
export { LogicError } from './logic.mjs';
export {
  sumSeries,
  productSeries,
  closedFormSum,
  arithmeticSum,
  geometricSum,
  recurrenceTerms,
  nthTerm,
  characteristicPolynomial,
} from './series.mjs';
export {
  continuedFraction,
  fromContinuedFraction,
  convergents,
  approximate,
  sqrtContinuedFraction,
  pell,
  formatContinuedFraction,
  formatPeriodic,
  parseContinuedFraction,
} from './cfrac.mjs';
export { toBase, fromBase, expansion, parseInteger, baseOf, bits } from './bases.mjs';
export { fit, Fit, RegressionError, parsePoints, covariance, correlation, correlationSquared, meanOf } from './regression.mjs';

export function calculate(source, vars = {}, functions = new Map()) {
  return evaluate(parse(source), vars, functions);
}

// Like `calculate`, but with exact rational arithmetic: returns a Fraction.
// `calculateExact('0.1 + 0.2').toString()` is "3/10".
export function calculateExact(source, vars = {}, functions = new Map()) {
  return evaluateExact(parse(source, { raw: true }), vars, functions);
}

// A calculator that remembers user-defined functions between calls.
// `run('f(x) = x*2')` defines f and returns undefined; `run('f(4)')` returns 8.
// With `{ exact: true }` it uses exact rational arithmetic and returns Fractions.
export function createCalculator(initialVars = {}, { exact = false } = {}) {
  const vars = { ...initialVars };
  const functions = new Map();
  const calc = exact ? calculateExact : calculate;
  return { vars, functions, exact, run: (source) => calc(source, vars, functions) };
}

// Small expression calculator. This module is the public entry point; the work is
// done by the lexer, the parser and the evaluator:
//
//   errors.mjs     CalcError
//   lexer.mjs      tokenize(src)             -> tokens
//   parser.mjs     parse(srcOrTokens)        -> AST
//   evaluator.mjs  evaluate(ast, vars, funcs) -> number (or undefined for a definition)
//   format.mjs     format(astOrSource)       -> source text with minimal parentheses
//   derivative.mjs derivative(astOrSource, v) -> AST of d/dv, simplified
//   numeric.mjs    findRoot(expr, opts), integrate(expr, v, a, b) -> number
//   plot.mjs       plot(expr, opts)         -> ASCII graph as a string
//   taylor.mjs     taylor(expr, opts)       -> Taylor polynomial AST
//   latex.mjs      toLatex(astOrSource)     -> LaTeX math string
//   matrix.mjs     matrix.determinant, inverse, solveLinear, ...   exact matrix algebra
//   units.mjs      convert(value, from, to)   exact unit conversion (km to mi, degC to degF)
//   bases.mjs      toBase(value, base), fromBase(text, base)   exact number bases 2 to 36
//   numtheory.mjs  isPrime, factorize, nextPrime, primesBetween, totient, modPow, crt ...   BigInt number theory
//   polynomial.mjs Polynomial   exact polynomial algebra: expand, divide, gcd, roots
//   complex.mjs    Complex     exact complex numbers: (1 + 2i)*(3 - i), sqrt(-4)
//   continued.mjs continuedFraction, convergents, bestApproximation, pell   continued fractions
//   rational.mjs   Rational, the BigInt fraction used by exact mode ({ exact: true })

import { parse } from "./parser.mjs";
import { evaluate } from "./evaluator.mjs";

export { CalcError } from "./errors.mjs";
export { Rational } from "./rational.mjs";
export { format } from "./format.mjs";
export { derivative } from "./derivative.mjs";
export { findRoot, integrate } from "./numeric.mjs";
export { plot } from "./plot.mjs";
export { taylor } from "./taylor.mjs";
export { toLatex } from "./latex.mjs";
export * as matrix from "./matrix.mjs";
export * as units from "./units.mjs";
export { convert } from "./units.mjs";
export * as bases from "./bases.mjs";
export { toBase, fromBase, convertBase } from "./bases.mjs";
export * as numtheory from "./numtheory.mjs";
export { Polynomial } from "./polynomial.mjs";
export { Complex } from "./complex.mjs";
export * as continued from "./continued.mjs";
export { tokenize } from "./lexer.mjs";
export { parse } from "./parser.mjs";
export { evaluate, isBuiltin } from "./evaluator.mjs";

// Pass { exact: true } for exact rational arithmetic: the result is then a Rational.
export function calc(src, vars = {}, funcs = {}, { exact = false } = {}) {
  return evaluate(parse(src, { exact }), vars, funcs, { exact });
}

// Keeps variables and user-defined functions between calls to run().
export class Calculator {
  constructor({ vars = {}, funcs = {}, exact = false } = {}) {
    this.vars = { ...vars };
    this.funcs = { ...funcs };
    this.exact = exact;
  }

  run(src) {
    return calc(src, this.vars, this.funcs, { exact: this.exact });
  }
}

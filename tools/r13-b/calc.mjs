// A small expression calculator. This module is the public entry point; the
// work is split over three stages that you can also import directly:
//
//   lexer.mjs      tokenize(source)          text   -> tokens
//   parser.mjs     parse(input)              tokens -> AST
//   evaluator.mjs  evaluate(ast, vars, fns)  AST    -> number
//   printer.mjs    unparse(ast)              AST    -> source text
//   derive.mjs     simplify / differentiate  AST    -> AST
//   numeric.mjs    compile / integrate / solve / table  numeric analysis
//   matrix.mjs     Matrix: exact matrix arithmetic, determinant, inverse, solve
//   complex.mjs    Complex numbers, quadraticRoots
//   polynomial.mjs Polynomial: exact polynomial arithmetic, rational roots
//   units.mjs      convert / convertExact / parseUnit: exact unit conversion
//
// plus `calculate` (all three in one call) and `Calculator` (state: variables
// and user-defined functions) defined here. See README.md for the grammar,
// functions and examples.
//
// Errors: TokenizeError (lexer), ParseError (parser) and EvaluationError
// (evaluator) all extend CalcError. Tokenizer and parser errors carry the
// character `position` of the problem. Passing arguments of the wrong
// JavaScript type throws a plain TypeError.

import { BUILTIN_FUNCTIONS, EvaluationError, evaluate } from './evaluator.mjs';
import { parse } from './parser.mjs';

export { CalcError, TokenizeError, tokenize } from './lexer.mjs';
export { MAX_DEPTH, ParseError, parse } from './parser.mjs';
export {
  BUILTIN_FUNCTIONS,
  CONSTANTS,
  EvaluationError,
  MAX_CALL_DEPTH,
  MAX_EXACT_BITS,
  evaluate,
} from './evaluator.mjs';
export { Fraction } from './fraction.mjs';
export { MAX_MATRIX_SIZE, Matrix, MatrixError } from './matrix.mjs';
export { Complex, ComplexError, quadraticRoots } from './complex.mjs';
export { MAX_POLYNOMIAL_DEGREE, Polynomial, PolynomialError } from './polynomial.mjs';
export {
  UNIT_PREFIXES,
  UnitError,
  convert,
  convertExact,
  convertQuantity,
  dimensionOf,
  listUnits,
  parseQuantity,
  parseUnit,
} from './units.mjs';
export { prettyPrint, unparse } from './printer.mjs';
export { DifferentiationError, derivative, differentiate, simplify } from './derive.mjs';
export {
  MAX_TABLE_ROWS,
  NumericError,
  bisect,
  compile,
  freeVariables,
  integrate,
  newton,
  solve,
  table,
} from './numeric.mjs';

/**
 * Tokenize, parse and evaluate `source` in one step. `source` must be an
 * expression; use `Calculator` to run function definitions. Pass
 * `{ exact: true }` as `options` for exact rational arithmetic (the result is
 * then a `Fraction`).
 */
export function calculate(source, vars = {}, functions = new Map(), options = {}) {
  return evaluate(parse(source, options), vars, functions, options);
}

/**
 * A calculator with state: variables (`vars`, a plain object you may modify)
 * and user-defined functions (`functions`, a Map).
 *
 *   const calc = new Calculator({ k: 3 });
 *   calc.run('f(x) = x * k');   // defines f, returns undefined
 *   calc.run('f(2) + 1');       // 7
 *
 * `new Calculator(vars, { exact: true })` does exact rational arithmetic:
 * every result is a `Fraction` and `vars` hold Fractions (or BigInts/numbers).
 */
export class Calculator {
  constructor(vars = {}, { exact = false } = {}) {
    if (vars === null || typeof vars !== 'object') {
      throw new TypeError('vars must be an object');
    }
    this.vars = { ...vars };
    this.functions = new Map();
    this.exact = Boolean(exact);
  }

  /** Define (or replace) a user function. Built-in names cannot be redefined. */
  define(name, params, body) {
    if (BUILTIN_FUNCTIONS.includes(name)) {
      throw new EvaluationError(`Cannot redefine built-in function '${name}'`);
    }
    this.functions.set(name, { params: [...params], body });
  }

  /**
   * Run one statement. A definition registers the function and returns
   * undefined; an expression returns its numeric value.
   */
  run(source) {
    const ast = parse(source, { exact: this.exact });
    if (ast.type === 'def') {
      this.define(ast.name, ast.params, ast.body);
      return undefined;
    }
    return evaluate(ast, this.vars, this.functions, { exact: this.exact });
  }
}

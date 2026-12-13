// A small expression calculator. This module is the public entry point; the
// work is split over three stages that you can also import directly:
//
//   lexer.mjs      tokenize(source)          text   -> tokens
//   parser.mjs     parse(input)              tokens -> AST
//   evaluator.mjs  evaluate(ast, vars, fns)  AST    -> number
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
export { BUILTIN_FUNCTIONS, EvaluationError, MAX_CALL_DEPTH, evaluate } from './evaluator.mjs';

/**
 * Tokenize, parse and evaluate `source` in one step. `source` must be an
 * expression; use `Calculator` to run function definitions.
 */
export function calculate(source, vars = {}, functions = new Map()) {
  return evaluate(parse(source), vars, functions);
}

/**
 * A calculator with state: variables (`vars`, a plain object you may modify)
 * and user-defined functions (`functions`, a Map).
 *
 *   const calc = new Calculator({ k: 3 });
 *   calc.run('f(x) = x * k');   // defines f, returns undefined
 *   calc.run('f(2) + 1');       // 7
 */
export class Calculator {
  constructor(vars = {}) {
    if (vars === null || typeof vars !== 'object') {
      throw new TypeError('vars must be an object');
    }
    this.vars = { ...vars };
    this.functions = new Map();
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
    const ast = parse(source);
    if (ast.type === 'def') {
      this.define(ast.name, ast.params, ast.body);
      return undefined;
    }
    return evaluate(ast, this.vars, this.functions);
  }
}

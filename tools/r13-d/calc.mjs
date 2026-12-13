// Small expression calculator. This module is the public entry point; the work is
// done by the lexer, the parser and the evaluator:
//
//   errors.mjs     CalcError
//   lexer.mjs      tokenize(src)             -> tokens
//   parser.mjs     parse(srcOrTokens)        -> AST
//   evaluator.mjs  evaluate(ast, vars, funcs) -> number (or undefined for a definition)

import { parse } from "./parser.mjs";
import { evaluate } from "./evaluator.mjs";

export { CalcError } from "./errors.mjs";
export { tokenize } from "./lexer.mjs";
export { parse } from "./parser.mjs";
export { evaluate, isBuiltin } from "./evaluator.mjs";

export function calc(src, vars = {}, funcs = {}) {
  return evaluate(parse(src), vars, funcs);
}

// Keeps variables and user-defined functions between calls to run().
export class Calculator {
  constructor({ vars = {}, funcs = {} } = {}) {
    this.vars = { ...vars };
    this.funcs = { ...funcs };
  }

  run(src) {
    return calc(src, this.vars, this.funcs);
  }
}

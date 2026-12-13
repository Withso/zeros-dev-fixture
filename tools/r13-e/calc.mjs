// A small expression calculator: tokenizer -> recursive-descent parser -> evaluator.
//
// This module is the public entry point and re-exports the pieces:
//   errors.mjs     CalcError, TokenizeError, ParseError, EvaluationError
//   lexer.mjs      tokenize
//   parser.mjs     parse (grammar documented there)
//   evaluator.mjs  evaluate, BUILTIN_FUNCTIONS

import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';

export { CalcError, TokenizeError, ParseError, EvaluationError } from './errors.mjs';
export { tokenize } from './lexer.mjs';
export { parse } from './parser.mjs';
export { evaluate, BUILTIN_FUNCTIONS } from './evaluator.mjs';

export function calculate(src, vars = {}, functions = new Map()) {
  return evaluate(parse(src), vars, functions);
}

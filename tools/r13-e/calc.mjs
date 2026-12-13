// A small expression calculator: tokenizer -> recursive-descent parser -> evaluator.
//
// This module is the public entry point and re-exports the pieces:
//   errors.mjs     CalcError, TokenizeError, ParseError, EvaluationError
//   lexer.mjs      tokenize
//   parser.mjs     parse (grammar documented there)
//   evaluator.mjs  evaluate, BUILTIN_FUNCTIONS
//   fraction.mjs   Fraction, FractionError (exact rational numbers)

import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';

export { CalcError, TokenizeError, ParseError, EvaluationError } from './errors.mjs';
export { tokenize } from './lexer.mjs';
export { parse } from './parser.mjs';
export { evaluate, BUILTIN_FUNCTIONS } from './evaluator.mjs';
export { Fraction, FractionError } from './fraction.mjs';

// Pass { exact: true } for exact rational arithmetic: the result is a Fraction, not a number.
export function calculate(src, vars = {}, functions = new Map(), options = {}) {
  return evaluate(parse(src, options), vars, functions, options);
}

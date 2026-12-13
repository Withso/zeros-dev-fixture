// A small expression calculator: tokenizer -> recursive-descent parser -> evaluator.
//
// This module is the public entry point and re-exports the pieces:
//   errors.mjs     CalcError, TokenizeError, ParseError, EvaluationError
//   lexer.mjs      tokenize
//   parser.mjs     parse (grammar documented there)
//   evaluator.mjs  evaluate, BUILTIN_FUNCTIONS
//   fraction.mjs   Fraction, FractionError (exact rational numbers)
//   printer.mjs    unparse (syntax tree -> canonical source text)

import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';
import { unparse } from './printer.mjs';

export { CalcError, TokenizeError, ParseError, EvaluationError } from './errors.mjs';
export { tokenize } from './lexer.mjs';
export { parse } from './parser.mjs';
export { evaluate, BUILTIN_FUNCTIONS } from './evaluator.mjs';
export { Fraction, FractionError } from './fraction.mjs';
export { unparse } from './printer.mjs';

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

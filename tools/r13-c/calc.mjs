// Small expression calculator: lexer -> parser -> evaluator.
//
// This module is the public API; the pieces live in lexer.mjs, parser.mjs and
// evaluator.mjs and are re-exported here unchanged.

import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';

export { CalcSyntaxError, tokenize } from './lexer.mjs';
export { parse } from './parser.mjs';
export { CalcEvalError, BUILTINS, evaluate } from './evaluator.mjs';

export function calculate(source, vars = {}, functions = new Map()) {
  return evaluate(parse(source), vars, functions);
}

// A calculator that remembers user-defined functions between calls.
// `run('f(x) = x*2')` defines f and returns undefined; `run('f(4)')` returns 8.
export function createCalculator(initialVars = {}) {
  const vars = { ...initialVars };
  const functions = new Map();
  return { vars, functions, run: (source) => calculate(source, vars, functions) };
}

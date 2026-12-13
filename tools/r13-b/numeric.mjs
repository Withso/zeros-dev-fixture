// Numeric analysis on expressions (floating point).
//
//   compile(ast | source, options)   expression -> fast JavaScript function
//   freeVariables(ast)               names an expression reads
//   integrate(f, a, b, options)      definite integral (composite Simpson rule)
//   bisect(f, a, b, options)         root in a bracketing interval
//   newton(f, df, x0, options)       root from a starting guess
//   solve(source, options)           root of an expression or equation
//   table(source, options)           values of an expression over a range
//
// `f` is a JavaScript function of one number, or (for `integrate`) an
// expression string. Expression strings use the calculator language, so
// variables, user-defined functions and the built-ins all work. A solver or
// table works with one free variable: pass `variable`, or let it be inferred
// when the expression has exactly one free variable that is not in `vars`
// (an expression with none uses `x`).
//
// Errors: a NumericError for a numeric problem (no sign change, no
// convergence, a function that returns something that is not a finite
// number); the calculator's own EvaluationError / ParseError for problems
// with an expression; a TypeError for arguments of the wrong type and a
// RangeError for arguments of the right type but a bad value.

import { DifferentiationError, differentiate } from './derive.mjs';
import {
  EvaluationError,
  applyBuiltin,
  checkUserCall,
  floatArithmetic,
  isBuiltin,
  isConstant,
} from './evaluator.mjs';
import { CalcError } from './lexer.mjs';
import { ParseError, parse } from './parser.mjs';

export class NumericError extends CalcError {}

/** The most rows `table` produces. */
export const MAX_TABLE_ROWS = 10_000;

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_INTERVALS = 10_000_000;

const BINARY_OPERATIONS = new Map([
  ['+', floatArithmetic.add],
  ['-', floatArithmetic.sub],
  ['*', floatArithmetic.mul],
  ['/', floatArithmetic.div],
  ['^', floatArithmetic.pow],
]);

function finiteNumber(value, what) {
  if (typeof value !== 'number') throw new TypeError(`${what} must be a number`);
  if (!Number.isFinite(value)) throw new RangeError(`${what} must be finite`);
  return value;
}

// --- free variables --------------------------------------------------------

/**
 * The names of the variables an expression reads, sorted and without
 * duplicates. Function names and the predefined constants (pi, e, tau) are not
 * variables, and a definition's own parameters are not free in its body.
 */
export function freeVariables(ast) {
  const names = new Set();
  function walk(node, bound) {
    if (node === null || typeof node !== 'object') throw new TypeError('Invalid AST: a node must be an object');
    switch (node.type) {
      case 'num':
        return;
      case 'var':
        if (!bound.has(node.name) && !isConstant(node.name)) names.add(node.name);
        return;
      case 'unary':
        walk(node.arg, bound);
        return;
      case 'binary':
        walk(node.left, bound);
        walk(node.right, bound);
        return;
      case 'call':
        if (!Array.isArray(node.args)) throw new TypeError('Invalid AST: call args must be an array');
        for (const arg of node.args) walk(arg, bound);
        return;
      case 'def':
        walk(node.body, new Set([...bound, ...node.params]));
        return;
      default:
        throw new TypeError(`Invalid AST: unknown node type ${String(node.type)}`);
    }
  }
  walk(ast, new Set());
  return [...names].sort();
}

function inferVariable(ast, vars, explicit) {
  if (explicit !== undefined) {
    if (typeof explicit !== 'string' || !IDENTIFIER_RE.test(explicit)) {
      throw new TypeError(`variable must be an identifier, got ${String(explicit)}`);
    }
    return explicit;
  }
  const free = freeVariables(ast).filter((name) => !Object.hasOwn(vars, name));
  if (free.length === 0) return 'x';
  if (free.length === 1) return free[0];
  throw new NumericError(
    `Cannot tell which variable to use: the expression has several free variables (${free.join(', ')}); ` +
      'name one explicitly or give the others values',
  );
}

// --- compiler --------------------------------------------------------------

/**
 * Compile an expression (source text or an AST) into a JavaScript function.
 *
 * `compile(ast, { params, vars, functions })(...args)` returns exactly what
 * `evaluate(ast, { ...vars, [params[i]]: args[i] }, functions)` returns, and
 * throws the same errors, but the tree is walked only once, when compiling.
 * `params` are the argument names, in order (they shadow `vars`); `vars` are
 * constants whose values are read when compiling; `functions` is a Map of user-defined
 * functions as in `evaluate` (looked up when called). Calling the function
 * with the wrong number of arguments is a TypeError. A definition (`f(x) = ...`)
 * is not an expression: compiling it throws an EvaluationError, as do unknown
 * node types. Problems that depend on the values (an undefined variable, a
 * division by zero, a non-finite result) are thrown when the function runs.
 */
export function compile(input, { params = [], vars = {}, functions = new Map() } = {}) {
  if (
    !Array.isArray(params) ||
    params.some((p) => typeof p !== 'string' || !IDENTIFIER_RE.test(p)) ||
    new Set(params).size !== params.length
  ) {
    throw new TypeError('params must be an array of distinct identifiers');
  }
  if (vars === null || typeof vars !== 'object') throw new TypeError('vars must be an object');
  if (!(functions instanceof Map)) throw new TypeError('functions must be a Map');
  const ast = typeof input === 'string' ? parse(input) : input;

  const paramIndex = new Map(params.map((name, i) => [name, i]));
  const bodies = new Map(); // user function -> compiled body

  // A compiled node is `(frame) => number` with frame = { args, locals, depth }:
  // the arguments of the compiled function, the parameters of the user function
  // being run (or null at top level) and the user-function call depth.
  function compileNode(node, localIndex) {
    if (node === null || typeof node !== 'object') throw new EvaluationError('Invalid AST node');
    switch (node.type) {
      case 'num': {
        const value = floatArithmetic.literal(node);
        return () => value;
      }
      case 'var': {
        const { name } = node;
        if (localIndex !== null && localIndex.has(name)) {
          const i = localIndex.get(name);
          return (frame) => frame.locals[i];
        }
        if (paramIndex.has(name)) {
          const i = paramIndex.get(name);
          return (frame) => floatArithmetic.variable(frame.args[i], name);
        }
        if (Object.hasOwn(vars, name)) {
          const value = vars[name]; // read now: later changes to `vars` are not seen
          return () => floatArithmetic.variable(value, name);
        }
        if (isConstant(name)) {
          const value = floatArithmetic.constant(name);
          return () => value;
        }
        return () => {
          throw new EvaluationError(`Undefined variable '${name}'`);
        };
      }
      case 'unary': {
        if (node.op !== '-') throw new EvaluationError(`Unknown unary operator '${node.op}'`);
        const arg = compileNode(node.arg, localIndex);
        return (frame) => floatArithmetic.neg(arg(frame));
      }
      case 'binary': {
        const operation = BINARY_OPERATIONS.get(node.op);
        if (operation === undefined) throw new EvaluationError(`Unknown binary operator '${node.op}'`);
        const left = compileNode(node.left, localIndex);
        const right = compileNode(node.right, localIndex);
        return (frame) => operation(left(frame), right(frame));
      }
      case 'call': {
        const { name } = node;
        const args = node.args.map((arg) => compileNode(arg, localIndex));
        if (isBuiltin(name)) {
          return (frame) => applyBuiltin(floatArithmetic, name, args.map((arg) => arg(frame)));
        }
        return (frame) => {
          const values = args.map((arg) => arg(frame)); // arguments first, in the caller's scope
          const fn = functions.get(name);
          checkUserCall(name, fn, values.length, frame.depth);
          return bodyOf(fn)({ args: frame.args, locals: values, depth: frame.depth + 1 });
        };
      }
      case 'def':
        throw new EvaluationError(
          `'${node.name}(...) = ...' is a definition, not an expression; run it with Calculator.run`,
        );
      default:
        throw new EvaluationError(`Unknown node type '${node.type}'`);
    }
  }

  function bodyOf(fn) {
    let body = bodies.get(fn);
    if (body === undefined) {
      body = compileNode(fn.body, new Map(fn.params.map((param, i) => [param, i])));
      bodies.set(fn, body);
    }
    return body;
  }

  const run = compileNode(ast, null);
  return (...args) => {
    if (args.length !== params.length) {
      throw new TypeError(`Expected ${params.length} argument${params.length === 1 ? '' : 's'}, got ${args.length}`);
    }
    return run({ args, locals: null, depth: 0 });
  };
}

// --- helpers for the numeric methods ---------------------------------------

/** Evaluate `f` at `x`, requiring a finite number. */
function sample(f, x) {
  const y = f(x);
  if (typeof y !== 'number' || !Number.isFinite(y)) {
    throw new NumericError(`The function does not give a finite number at x = ${x} (got ${String(y)})`);
  }
  return y;
}

function requireFunction(f, what) {
  if (typeof f !== 'function') throw new TypeError(`${what} must be a function`);
}

function positiveFinite(value, what) {
  if (typeof value !== 'number') throw new TypeError(`${what} must be a number`);
  if (!(value > 0) || !Number.isFinite(value)) throw new RangeError(`${what} must be a positive finite number`);
  return value;
}

function positiveInteger(value, what) {
  if (typeof value !== 'number') throw new TypeError(`${what} must be a number`);
  if (!Number.isInteger(value) || value < 1) throw new RangeError(`${what} must be a positive integer`);
  return value;
}

/** Compile an AST into a function of one variable, inferring the variable if needed. */
function compileOneVariable(ast, { variable, vars = {}, functions = new Map() }) {
  const name = inferVariable(ast, vars, variable);
  return { name, f: compile(ast, { params: [name], vars, functions }) };
}

// --- integration -----------------------------------------------------------

/**
 * The definite integral of `f` from `a` to `b` by the composite Simpson rule
 * with `intervals` subintervals (an even number, default 1000). It is exact for
 * polynomials up to degree 3. `f` is a function, or an expression string (then
 * `variable`, `vars` and `functions` work as for `solve`). `a > b` gives the
 * negated integral. A function that returns a non-finite number anywhere
 * sampled is a NumericError.
 */
export function integrate(f, a, b, options = {}) {
  const { intervals = 1000, variable, vars, functions } = options;
  finiteNumber(a, 'a');
  finiteNumber(b, 'b');
  if (typeof intervals !== 'number') throw new TypeError('intervals must be a number');
  if (!Number.isInteger(intervals) || intervals < 2 || intervals % 2 !== 0 || intervals > MAX_INTERVALS) {
    throw new RangeError(`intervals must be an even integer from 2 to ${MAX_INTERVALS}`);
  }
  let fn = f;
  if (typeof f === 'string') {
    fn = compileOneVariable(parse(f), { variable, vars, functions }).f;
  } else {
    requireFunction(f, 'f');
  }
  if (a === b) return 0;
  const h = (b - a) / intervals;
  let sum = sample(fn, a) + sample(fn, b);
  for (let i = 1; i < intervals; i++) {
    sum += (i % 2 === 1 ? 4 : 2) * sample(fn, a + i * h);
  }
  return (h / 3) * sum;
}

// --- root finding ----------------------------------------------------------

/**
 * A root of `f` in [a, b] by bisection; f(a) and f(b) must have opposite signs
 * (or one of them be 0). The search stops when the interval is narrower than
 * `tolerance` (absolute below 1, relative above; default 1e-12). It always
 * converges for a continuous `f`; it throws a NumericError if the interval
 * does not bracket a root or `maxIterations` (default 200) is exceeded.
 */
export function bisect(f, a, b, { tolerance = 1e-12, maxIterations = 200 } = {}) {
  requireFunction(f, 'f');
  finiteNumber(a, 'a');
  finiteNumber(b, 'b');
  positiveFinite(tolerance, 'tolerance');
  positiveInteger(maxIterations, 'maxIterations');
  if (a > b) [a, b] = [b, a];
  let fa = sample(f, a);
  const fb = sample(f, b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (Math.sign(fa) === Math.sign(fb)) {
    throw new NumericError(`f(${a}) and f(${b}) have the same sign, so [${a}, ${b}] does not bracket a root`);
  }
  for (let i = 0; i < maxIterations; i++) {
    const mid = a + (b - a) / 2;
    if (mid === a || mid === b) return mid; // no more doubles between a and b
    const fm = sample(f, mid);
    if (fm === 0 || (b - a) / 2 < tolerance * Math.max(1, Math.abs(mid))) return mid;
    if (Math.sign(fm) === Math.sign(fa)) {
      a = mid;
      fa = fm;
    } else {
      b = mid;
    }
  }
  throw new NumericError(`Bisection did not converge within ${maxIterations} iterations`);
}

/**
 * A root of `f` by Newton's method from `x0`, given the derivative `df`. It
 * stops when a step is smaller than `tolerance` (default 1e-12, relative above
 * 1). A zero derivative, a step that is not finite, or no convergence within
 * `maxIterations` (default 100) is a NumericError.
 */
export function newton(f, df, x0, { tolerance = 1e-12, maxIterations = 100 } = {}) {
  requireFunction(f, 'f');
  requireFunction(df, 'df');
  finiteNumber(x0, 'x0');
  positiveFinite(tolerance, 'tolerance');
  positiveInteger(maxIterations, 'maxIterations');
  let x = x0;
  for (let i = 0; i < maxIterations; i++) {
    const fx = sample(f, x);
    if (fx === 0) return x;
    const slope = sample(df, x);
    if (slope === 0) {
      throw new NumericError(`The derivative is zero at x = ${x}; Newton's method cannot continue`);
    }
    const next = x - fx / slope;
    if (!Number.isFinite(next)) {
      throw new NumericError(`Newton's method left the finite numbers at x = ${x}`);
    }
    if (Math.abs(next - x) <= tolerance * Math.max(1, Math.abs(next))) return next;
    x = next;
  }
  throw new NumericError(`Newton's method did not converge within ${maxIterations} iterations`);
}

// An expression, or an equation `lhs = rhs` (turned into lhs - rhs).
function parseEquation(source) {
  if (typeof source !== 'string') throw new TypeError('source must be a string');
  const sides = source.split('=');
  if (sides.length === 1) return parse(source);
  if (sides.length > 2) {
    const second = source.indexOf('=', source.indexOf('=') + 1);
    throw new ParseError(`An equation has exactly one '=' (second one at position ${second})`, second);
  }
  return { type: 'binary', op: '-', left: parse(sides[0]), right: parse(sides[1]) };
}

/**
 * Solve an expression for 0, or an equation `lhs = rhs`, for one variable.
 *
 * Options: `bracket: [a, b]` uses bisection; `guess` uses Newton's method with
 * the symbolic derivative (or a numeric one when the expression cannot be
 * differentiated, e.g. it uses `max`). One of the two is required. Also
 * `variable`, `vars` (constants), `functions` (a Map of user-defined
 * functions), `tolerance` and `maxIterations`.
 */
export function solve(source, options = {}) {
  const { bracket, guess, tolerance, maxIterations, ...rest } = options;
  const ast = parseEquation(source);
  const { name, f } = compileOneVariable(ast, rest);
  const solverOptions = { tolerance, maxIterations };
  if (bracket !== undefined) {
    if (!Array.isArray(bracket) || bracket.length !== 2) throw new TypeError('bracket must be an array [a, b]');
    return bisect(f, bracket[0], bracket[1], solverOptions);
  }
  if (guess !== undefined) {
    let df;
    try {
      df = compile(differentiate(ast, name), { params: [name], vars: rest.vars, functions: rest.functions });
    } catch (error) {
      if (!(error instanceof DifferentiationError)) throw error;
      df = (x) => {
        const h = 1e-6 * Math.max(1, Math.abs(x));
        return (f(x + h) - f(x - h)) / (2 * h);
      };
    }
    return newton(f, df, guess, solverOptions);
  }
  throw new TypeError('solve needs a bracket ([a, b]) or a guess');
}

// --- tables ----------------------------------------------------------------

/**
 * Values of an expression for `variable` from `from` to `to` in steps of
 * `step` (default 1; negative to count down). Returns rows `{ x, value }`, or
 * `{ x, error }` (the message) where the expression cannot be evaluated, such
 * as `1/x` at 0. The x values are the nearest clean numbers (0.1, 0.2, 0.3,
 * not 0.30000000000000004). At most MAX_TABLE_ROWS rows.
 */
export function table(source, { from, to, step = 1, ...rest } = {}) {
  if (typeof source !== 'string') throw new TypeError('source must be a string');
  finiteNumber(from, 'from');
  finiteNumber(to, 'to');
  finiteNumber(step, 'step');
  if (step === 0) throw new RangeError('step must not be 0');
  const span = to - from;
  if (span !== 0 && Math.sign(span) !== Math.sign(step)) {
    throw new RangeError(`step ${step} moves away from ${to}`);
  }
  const count = Math.floor(Math.abs(span / step) + 1e-9) + 1;
  if (count > MAX_TABLE_ROWS) {
    throw new RangeError(`The table would have ${count} rows; the limit is ${MAX_TABLE_ROWS}`);
  }
  const { f } = compileOneVariable(parse(source), rest);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const x = Number((from + i * step).toPrecision(15));
    try {
      rows.push({ x, value: f(x) });
    } catch (error) {
      if (!(error instanceof CalcError)) throw error;
      rows.push({ x, error: error.message });
    }
  }
  return rows;
}

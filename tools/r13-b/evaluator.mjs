// Stage 3 of the calculator: evaluate an AST from parser.mjs.
//
// Functions: the built-ins are sin, cos, sqrt (one argument each) and min, max
// (one or more arguments). User-defined functions are passed in as a Map of
// `name -> { params, body }` (this is what `Calculator` in calc.mjs stores).
// A function body sees its parameters first and then the variables; functions
// are looked up when called, so a function may use one that is defined later.
// There is no conditional, so recursion can never terminate and is cut off at
// MAX_CALL_DEPTH.

import { CalcError } from './lexer.mjs';

export class EvaluationError extends CalcError {}

/** Maximum depth of nested user-defined function calls during evaluation. */
export const MAX_CALL_DEPTH = 200;

const BUILTINS = new Map([
  ['sin', { min: 1, max: 1, fn: Math.sin }],
  ['cos', { min: 1, max: 1, fn: Math.cos }],
  ['sqrt', { min: 1, max: 1, fn: Math.sqrt }],
  ['min', { min: 1, max: Infinity, fn: Math.min }],
  ['max', { min: 1, max: Infinity, fn: Math.max }],
]);

/** Names of the built-in functions; they cannot be redefined. */
export const BUILTIN_FUNCTIONS = Object.freeze([...BUILTINS.keys()]);

function checked(result, what) {
  if (!Number.isFinite(result)) {
    throw new EvaluationError(`${what} does not produce a finite number`);
  }
  // Normalise -0 to 0.
  return result === 0 ? 0 : result;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/**
 * Evaluate an expression AST from `parse`. `vars` maps variable names to
 * finite numbers; `functions` is a Map of user-defined functions
 * (name -> `{ params, body }`).
 *
 * Throws EvaluationError for undefined variables or functions, wrong argument
 * counts, division by zero, unknown node types, definitions (statements, not
 * expressions) and any operation whose result is not a finite number
 * (overflow, `0^-1`, `sqrt(-1)`, ...).
 */
export function evaluate(node, vars = {}, functions = new Map()) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('vars must be an object');
  }
  if (!(functions instanceof Map)) {
    throw new TypeError('functions must be a Map');
  }

  // `locals` holds the parameters of the user function being run (or null at
  // top level); `callDepth` counts nested user-function calls.
  function ev(n, locals, callDepth) {
    if (n === null || typeof n !== 'object') {
      throw new EvaluationError('Invalid AST node');
    }
    switch (n.type) {
      case 'num':
        return n.value;
      case 'var': {
        if (locals !== null && locals.has(n.name)) return locals.get(n.name);
        if (!Object.hasOwn(vars, n.name)) {
          throw new EvaluationError(`Undefined variable '${n.name}'`);
        }
        const value = vars[n.name];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new EvaluationError(`Variable '${n.name}' must be a finite number`);
        }
        return value;
      }
      case 'unary':
        if (n.op !== '-') throw new EvaluationError(`Unknown unary operator '${n.op}'`);
        return checked(-ev(n.arg, locals, callDepth), `Negation`);
      case 'binary': {
        const left = ev(n.left, locals, callDepth);
        const right = ev(n.right, locals, callDepth);
        switch (n.op) {
          case '+':
            return checked(left + right, 'Addition');
          case '-':
            return checked(left - right, 'Subtraction');
          case '*':
            return checked(left * right, 'Multiplication');
          case '/':
            if (right === 0) throw new EvaluationError('Division by zero');
            return checked(left / right, 'Division');
          case '^':
            return checked(left ** right, `Exponentiation ${left}^${right}`);
          default:
            throw new EvaluationError(`Unknown binary operator '${n.op}'`);
        }
      }
      case 'call': {
        // Arguments are evaluated in the caller's scope.
        const args = n.args.map((arg) => ev(arg, locals, callDepth));
        const builtin = BUILTINS.get(n.name);
        if (builtin !== undefined) {
          if (args.length < builtin.min || args.length > builtin.max) {
            const expected =
              builtin.max === Infinity
                ? `at least ${plural(builtin.min, 'argument')}`
                : plural(builtin.min, 'argument');
            throw new EvaluationError(`${n.name}() expects ${expected}, got ${args.length}`);
          }
          return checked(builtin.fn(...args), `${n.name}()`);
        }
        const fn = functions.get(n.name);
        if (fn === undefined) {
          throw new EvaluationError(`Undefined function '${n.name}'`);
        }
        if (args.length !== fn.params.length) {
          throw new EvaluationError(
            `${n.name}() expects ${plural(fn.params.length, 'argument')}, got ${args.length}`,
          );
        }
        if (callDepth >= MAX_CALL_DEPTH) {
          throw new EvaluationError(
            `Maximum call depth (${MAX_CALL_DEPTH}) exceeded in '${n.name}()'; recursion cannot terminate`,
          );
        }
        const scope = new Map(fn.params.map((param, i) => [param, args[i]]));
        return ev(fn.body, scope, callDepth + 1);
      }
      case 'def':
        throw new EvaluationError(
          `'${n.name}(...) = ...' is a definition, not an expression; run it with Calculator.run`,
        );
      default:
        throw new EvaluationError(`Unknown node type '${n.type}'`);
    }
  }

  return ev(node, null, 0);
}

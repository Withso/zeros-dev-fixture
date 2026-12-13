// Evaluator: runs a syntax tree against variables and a Map of user-defined functions.
//
// Built-in functions: sin, cos (radians), sqrt, and min / max (one or more arguments).
// User-defined functions live in a Map<string, { params, body }> that callers pass to
// evaluate()/calculate(); evaluating a definition registers it in that Map.

import { EvaluationError } from './errors.mjs';

const MAX_CALL_DEPTH = 100; // user-function call-stack limit

// Avoid leaking -0 to callers.
const clean = (n) => (n === 0 ? 0 : n);

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const BUILTINS = new Map([
  ['sin', { minArgs: 1, maxArgs: 1, fn: Math.sin }],
  ['cos', { minArgs: 1, maxArgs: 1, fn: Math.cos }],
  ['sqrt', { minArgs: 1, maxArgs: 1, fn: Math.sqrt }],
  ['min', { minArgs: 1, maxArgs: Infinity, fn: Math.min }],
  ['max', { minArgs: 1, maxArgs: Infinity, fn: Math.max }],
]);

export const BUILTIN_FUNCTIONS = Object.freeze([...BUILTINS.keys()]);

function callBuiltin(name, builtin, args) {
  const { minArgs, maxArgs, fn } = builtin;
  if (args.length < minArgs || args.length > maxArgs) {
    const expected = minArgs === maxArgs ? plural(minArgs, 'argument') : `at least ${plural(minArgs, 'argument')}`;
    throw new EvaluationError(`${name} expects ${expected} but got ${args.length}`);
  }
  const result = fn(...args);
  if (Number.isNaN(result)) {
    throw new EvaluationError(`${name}(${args.join(', ')}) is not a real number`);
  }
  return clean(result);
}

function callUser(name, fn, args, ctx) {
  if (args.length !== fn.params.length) {
    throw new EvaluationError(`${name} expects ${plural(fn.params.length, 'argument')} but got ${args.length}`);
  }
  if (ctx.depth >= MAX_CALL_DEPTH) {
    throw new EvaluationError(`maximum call depth exceeded in '${name}'`);
  }
  // Parameters shadow global variables; everything else stays visible.
  const scope = Object.fromEntries([...Object.entries(ctx.vars), ...fn.params.map((p, i) => [p, args[i]])]);
  return run(fn.body, { ...ctx, vars: scope, depth: ctx.depth + 1 });
}

function run(node, ctx) {
  switch (node?.type) {
    case 'num':
      return node.value;
    case 'var': {
      if (!Object.hasOwn(ctx.vars, node.name)) {
        throw new EvaluationError(`undefined variable '${node.name}'`);
      }
      const value = ctx.vars[node.name];
      if (typeof value !== 'number' || Number.isNaN(value)) {
        throw new EvaluationError(`variable '${node.name}' is not a number`);
      }
      return value;
    }
    case 'unary': {
      const arg = run(node.arg, ctx);
      return node.op === '-' ? clean(0 - arg) : arg;
    }
    case 'binary': {
      const left = run(node.left, ctx);
      const right = run(node.right, ctx);
      switch (node.op) {
        case '+':
          return clean(left + right);
        case '-':
          return clean(left - right);
        case '*':
          return clean(left * right);
        case '/':
          if (right === 0) throw new EvaluationError('division by zero');
          return clean(left / right);
        case '^': {
          const result = left ** right;
          if (Number.isNaN(result)) {
            throw new EvaluationError(`${left} ^ ${right} is not a real number`);
          }
          return clean(result);
        }
        default:
          throw new TypeError(`unknown operator '${node.op}'`);
      }
    }
    case 'call': {
      const user = ctx.functions.get(node.name);
      const builtin = user ? undefined : BUILTINS.get(node.name);
      if (!user && !builtin) {
        throw new EvaluationError(`undefined function '${node.name}'`);
      }
      const args = node.args.map((arg) => run(arg, ctx));
      return user ? callUser(node.name, user, args, ctx) : callBuiltin(node.name, builtin, args);
    }
    default:
      throw new TypeError('invalid AST node');
  }
}

// Evaluates an expression and returns a number. Evaluating a definition registers the
// function in `functions` and returns undefined.
export function evaluate(node, vars = {}, functions = new Map()) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('variables must be an object');
  }
  if (!(functions instanceof Map)) {
    throw new TypeError('functions must be a Map');
  }
  if (node?.type === 'def') {
    if (BUILTINS.has(node.name)) {
      throw new EvaluationError(`cannot redefine built-in function '${node.name}'`);
    }
    functions.set(node.name, { params: node.params, body: node.body });
    return undefined;
  }
  return run(node, { vars, functions, depth: 0 });
}

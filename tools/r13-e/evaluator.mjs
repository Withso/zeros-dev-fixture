// Evaluator: runs a syntax tree against variables and a Map of user-defined functions.
//
// Built-in functions: sin, cos (radians), sqrt, and min / max (one or more arguments).
// User-defined functions live in a Map<string, { params, body }> that callers pass to
// evaluate()/calculate(); evaluating a definition registers it in that Map.
//
// Two arithmetic modes share one tree walker:
//   float (default)  JavaScript numbers
//   exact            Fraction values (BigInt numerator/denominator, see fraction.mjs);
//                    enabled with { exact: true }. sin and cos are unavailable, and sqrt,
//                    ^ with a fractional exponent and so on succeed only for exact results.

import { EvaluationError } from './errors.mjs';
import { Fraction, FractionError } from './fraction.mjs';

const MAX_CALL_DEPTH = 100; // user-function call-stack limit

// Avoid leaking -0 to callers.
const clean = (n) => (n === 0 ? 0 : n);

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Turns a FractionError (no rational answer) into the evaluator's own error type.
function exactly(fn) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof FractionError) throw new EvaluationError(e.message);
    throw e;
  }
}

const unavailableExactly = (name) => () => {
  throw new EvaluationError(`${name} is not available in exact mode`);
};

const BUILTINS = new Map([
  ['sin', { minArgs: 1, maxArgs: 1, fn: Math.sin, exact: unavailableExactly('sin') }],
  ['cos', { minArgs: 1, maxArgs: 1, fn: Math.cos, exact: unavailableExactly('cos') }],
  ['sqrt', { minArgs: 1, maxArgs: 1, fn: Math.sqrt, exact: (x) => x.sqrt() }],
  ['min', { minArgs: 1, maxArgs: Infinity, fn: Math.min, exact: (...xs) => xs.reduce((a, b) => (b.cmp(a) < 0 ? b : a)) }],
  ['max', { minArgs: 1, maxArgs: Infinity, fn: Math.max, exact: (...xs) => xs.reduce((a, b) => (b.cmp(a) > 0 ? b : a)) }],
]);

export const BUILTIN_FUNCTIONS = Object.freeze([...BUILTINS.keys()]);

// Arithmetic for each mode. literal() and variable() turn tree/variable values into the
// mode's number type; the rest implement the operators.
const floatOps = {
  exact: false,
  literal: (node) => node.value,
  variable(value, name) {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new EvaluationError(`variable '${name}' is not a number`);
    }
    return value;
  },
  neg: (a) => clean(0 - a),
  '+': (a, b) => clean(a + b),
  '-': (a, b) => clean(a - b),
  '*': (a, b) => clean(a * b),
  '/'(a, b) {
    if (b === 0) throw new EvaluationError('division by zero');
    return clean(a / b);
  },
  '^'(a, b) {
    const result = a ** b;
    if (Number.isNaN(result)) {
      throw new EvaluationError(`${a} ^ ${b} is not a real number`);
    }
    return clean(result);
  },
};

const exactOps = {
  exact: true,
  // Uses the literal's source text when the parser kept it ({ exact: true } parsing), so
  // 12345678901234567890 and 0.1234567890123456789 are not squeezed through a double.
  literal: (node) => exactly(() => Fraction.from(node.text ?? String(node.value))),
  variable(value, name) {
    if (value instanceof Fraction) return value;
    if (typeof value === 'bigint' || (typeof value === 'number' && Number.isFinite(value))) {
      return Fraction.from(value);
    }
    throw new EvaluationError(`variable '${name}' is not a number`);
  },
  neg: (a) => a.neg(),
  '+': (a, b) => a.add(b),
  '-': (a, b) => a.sub(b),
  '*': (a, b) => a.mul(b),
  '/': (a, b) => exactly(() => a.div(b)),
  '^': (a, b) => exactly(() => a.pow(b)),
};

function callBuiltin(name, builtin, args, ops) {
  const { minArgs, maxArgs, fn } = builtin;
  if (args.length < minArgs || args.length > maxArgs) {
    const expected = minArgs === maxArgs ? plural(minArgs, 'argument') : `at least ${plural(minArgs, 'argument')}`;
    throw new EvaluationError(`${name} expects ${expected} but got ${args.length}`);
  }
  if (ops.exact) return exactly(() => builtin.exact(...args));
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
  const { ops } = ctx;
  switch (node?.type) {
    case 'num':
      return ops.literal(node);
    case 'var': {
      if (!Object.hasOwn(ctx.vars, node.name)) {
        throw new EvaluationError(`undefined variable '${node.name}'`);
      }
      return ops.variable(ctx.vars[node.name], node.name);
    }
    case 'unary': {
      const arg = run(node.arg, ctx);
      return node.op === '-' ? ops.neg(arg) : arg;
    }
    case 'binary': {
      const left = run(node.left, ctx);
      const right = run(node.right, ctx);
      if (!['+', '-', '*', '/', '^'].includes(node.op)) {
        throw new TypeError(`unknown operator '${node.op}'`);
      }
      return ops[node.op](left, right);
    }
    case 'call': {
      const user = ctx.functions.get(node.name);
      const builtin = user ? undefined : BUILTINS.get(node.name);
      if (!user && !builtin) {
        throw new EvaluationError(`undefined function '${node.name}'`);
      }
      const args = node.args.map((arg) => run(arg, ctx));
      return user ? callUser(node.name, user, args, ctx) : callBuiltin(node.name, builtin, args, ops);
    }
    default:
      throw new TypeError('invalid AST node');
  }
}

// Evaluates an expression: a number, or a Fraction when options.exact is true. Evaluating a
// definition registers the function in `functions` and returns undefined.
export function evaluate(node, vars = {}, functions = new Map(), options = {}) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('variables must be an object');
  }
  if (!(functions instanceof Map)) {
    throw new TypeError('functions must be a Map');
  }
  if (options === null || typeof options !== 'object') {
    throw new TypeError('options must be an object');
  }
  if (node?.type === 'def') {
    if (BUILTINS.has(node.name)) {
      throw new EvaluationError(`cannot redefine built-in function '${node.name}'`);
    }
    functions.set(node.name, { params: node.params, body: node.body });
    return undefined;
  }
  return run(node, { vars, functions, depth: 0, ops: options.exact ? exactOps : floatOps });
}

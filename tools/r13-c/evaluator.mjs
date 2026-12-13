// Evaluator: runs an AST against variables and functions.
//
// Built-in functions: sin, cos, sqrt (one argument) and min, max (one or more).
// User-defined functions live in a Map<name, { params, body }>; their bodies
// may use their parameters (which shadow variables), global variables, other
// functions and themselves.
//
// The evaluator is generic over an "arithmetic": the object that knows how to
// turn literals and variables into values and how to add, multiply, call
// built-ins and so on. `evaluate` uses ordinary JavaScript numbers;
// exact.mjs supplies an arithmetic over exact fractions.

export class CalcEvalError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CalcEvalError';
  }
}

function checkFinite(n, what) {
  if (!Number.isFinite(n)) {
    throw new CalcEvalError(`${what} is not a finite number`);
  }
  return n;
}

const MAX_CALL_DEPTH = 100;

// Built-in functions: [minimum arity, maximum arity, implementation].
export const BUILTINS = new Map([
  ['sin', [1, 1, Math.sin]],
  ['cos', [1, 1, Math.cos]],
  ['sqrt', [1, 1, Math.sqrt]],
  ['min', [1, Infinity, Math.min]],
  ['max', [1, Infinity, Math.max]],
]);

export const plural = (n) => `${n} argument${n === 1 ? '' : 's'}`;

// Arithmetic over JavaScript numbers (IEEE doubles); results must be finite.
const numberArithmetic = {
  builtins: new Map(
    [...BUILTINS].map(([name, [min, max, fn]]) => [
      name,
      [min, max, (...args) => checkFinite(fn(...args), `Result of ${name}()`)],
    ]),
  ),
  literal: (node) => node.value,
  variable(name, v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new CalcEvalError(`Variable "${name}" is not a finite number`);
    }
    return v;
  },
  neg: (v) => -v,
  add: (l, r) => checkFinite(l + r, 'Result of addition'),
  sub: (l, r) => checkFinite(l - r, 'Result of subtraction'),
  mul: (l, r) => checkFinite(l * r, 'Result of multiplication'),
  div(l, r) {
    if (r === 0) throw new CalcEvalError('Division by zero');
    return checkFinite(l / r, 'Result of division');
  },
  pow: (l, r) => checkFinite(l ** r, `Result of ${l} ^ ${r}`),
  finish: (result) => (Object.is(result, -0) ? 0 : result),
};

// Evaluates an AST with the given arithmetic. `vars` maps variable names to
// values; `functions` is a Map<name, { params, body }> of user-defined
// functions. A definition node adds to `functions` and evaluates to undefined.
export function evaluateWith(arithmetic, ast, vars = {}, functions = new Map()) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('vars must be an object');
  }
  if (!(functions instanceof Map)) {
    throw new TypeError('functions must be a Map');
  }
  let callDepth = 0;

  const call = (node, locals) => {
    const args = node.args.map((a) => run(a, locals));
    const builtin = arithmetic.builtins.get(node.name);
    if (builtin) {
      const [min, max, fn] = builtin;
      if (args.length < min || args.length > max) {
        const expected = min === max ? plural(min) : `at least ${plural(min)}`;
        throw new CalcEvalError(`Function "${node.name}" expects ${expected} but got ${args.length}`);
      }
      return fn(...args);
    }
    const user = functions.get(node.name);
    if (!user) {
      throw new CalcEvalError(`Undefined function "${node.name}"`);
    }
    if (args.length !== user.params.length) {
      throw new CalcEvalError(
        `Function "${node.name}" expects ${plural(user.params.length)} but got ${args.length}`,
      );
    }
    if (++callDepth > MAX_CALL_DEPTH) {
      throw new CalcEvalError('Maximum call depth exceeded');
    }
    try {
      return run(user.body, new Map(user.params.map((p, i) => [p, args[i]])));
    } finally {
      callDepth--;
    }
  };

  const run = (node, locals = null) => {
    switch (node?.type) {
      case 'num':
        return arithmetic.literal(node);
      case 'var': {
        if (locals?.has(node.name)) return locals.get(node.name);
        if (!Object.hasOwn(vars, node.name)) {
          throw new CalcEvalError(`Undefined variable "${node.name}"`);
        }
        return arithmetic.variable(node.name, vars[node.name]);
      }
      case 'call':
        return call(node, locals);
      case 'def':
        if (BUILTINS.has(node.name) || arithmetic.builtins.has(node.name)) {
          throw new CalcEvalError(`Cannot redefine built-in function "${node.name}"`);
        }
        functions.set(node.name, { params: node.params, body: node.body });
        return undefined;
      case 'unary': {
        const v = run(node.operand, locals);
        return node.op === '-' ? arithmetic.neg(v) : v;
      }
      case 'binary': {
        const l = run(node.left, locals);
        const r = run(node.right, locals);
        switch (node.op) {
          case '+': return arithmetic.add(l, r);
          case '-': return arithmetic.sub(l, r);
          case '*': return arithmetic.mul(l, r);
          case '/': return arithmetic.div(l, r);
          case '^': return arithmetic.pow(l, r);
          default: throw new CalcEvalError(`Unknown operator "${node.op}"`);
        }
      }
      default:
        throw new CalcEvalError('Invalid AST node');
    }
  };
  return arithmetic.finish(run(ast));
}

// Evaluates an AST with JavaScript numbers.
export function evaluate(ast, vars = {}, functions = new Map()) {
  return evaluateWith(numberArithmetic, ast, vars, functions);
}

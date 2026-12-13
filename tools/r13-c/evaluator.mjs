// Evaluator: runs an AST against variables and functions.
//
// Built-in functions: sin, cos, sqrt (one argument) and min, max (one or more).
// User-defined functions live in a Map<name, { params, body }>; their bodies
// may use their parameters (which shadow variables), global variables, other
// functions and themselves.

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

const plural = (n) => `${n} argument${n === 1 ? '' : 's'}`;

// Evaluates an AST. `vars` maps variable names to finite numbers; `functions` is a
// Map<name, { params, body }> of user-defined functions. A definition node adds
// to `functions` and evaluates to undefined.
export function evaluate(ast, vars = {}, functions = new Map()) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('vars must be an object');
  }
  if (!(functions instanceof Map)) {
    throw new TypeError('functions must be a Map');
  }
  let callDepth = 0;

  const call = (node, locals) => {
    const args = node.args.map((a) => run(a, locals));
    const builtin = BUILTINS.get(node.name);
    if (builtin) {
      const [min, max, fn] = builtin;
      if (args.length < min || args.length > max) {
        const expected = min === max ? plural(min) : `at least ${plural(min)}`;
        throw new CalcEvalError(`Function "${node.name}" expects ${expected} but got ${args.length}`);
      }
      return checkFinite(fn(...args), `Result of ${node.name}()`);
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
        return node.value;
      case 'var': {
        if (locals?.has(node.name)) return locals.get(node.name);
        if (!Object.hasOwn(vars, node.name)) {
          throw new CalcEvalError(`Undefined variable "${node.name}"`);
        }
        const v = vars[node.name];
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          throw new CalcEvalError(`Variable "${node.name}" is not a finite number`);
        }
        return v;
      }
      case 'call':
        return call(node, locals);
      case 'def':
        if (BUILTINS.has(node.name)) {
          throw new CalcEvalError(`Cannot redefine built-in function "${node.name}"`);
        }
        functions.set(node.name, { params: node.params, body: node.body });
        return undefined;
      case 'unary': {
        const v = run(node.operand, locals);
        return node.op === '-' ? -v : v;
      }
      case 'binary': {
        const l = run(node.left, locals);
        const r = run(node.right, locals);
        switch (node.op) {
          case '+': return checkFinite(l + r, 'Result of addition');
          case '-': return checkFinite(l - r, 'Result of subtraction');
          case '*': return checkFinite(l * r, 'Result of multiplication');
          case '/':
            if (r === 0) throw new CalcEvalError('Division by zero');
            return checkFinite(l / r, 'Result of division');
          case '^': return checkFinite(l ** r, `Result of ${l} ^ ${r}`);
          default: throw new CalcEvalError(`Unknown operator "${node.op}"`);
        }
      }
      default:
        throw new CalcEvalError('Invalid AST node');
    }
  };
  const result = run(ast);
  return Object.is(result, -0) ? 0 : result;
}

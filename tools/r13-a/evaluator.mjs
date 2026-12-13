// Evaluator: AST -> value.
//
// Evaluation is generic over an arithmetic backend ("ops"):
//   floatOps (default)  JavaScript numbers; results must be finite
//   exactOps            exact Fractions (options.exact), see exact.mjs
//
// Built-in functions: sin, cos, sqrt (one argument) and min, max (one or more).
// User-defined functions are passed in as a table { name: { params, body } };
// their bodies see their own parameters plus the caller's variables and are
// looked up when called.

import { CalcError } from './errors.mjs';
import { exactOps } from './exact.mjs';

const MAX_CALL_DEPTH = 100;

const BUILTINS = {
  sin: { min: 1, max: 1, fn: Math.sin },
  cos: { min: 1, max: 1, fn: Math.cos },
  sqrt: { min: 1, max: 1, fn: Math.sqrt },
  min: { min: 1, max: Infinity, fn: (...args) => Math.min(...args) },
  max: { min: 1, max: Infinity, fn: (...args) => Math.max(...args) },
};

export const BUILTIN_FUNCTIONS = Object.freeze(Object.keys(BUILTINS));

export function isBuiltin(name) {
  return Object.hasOwn(BUILTINS, name);
}

function checkFinite(value, what) {
  if (!Number.isFinite(value)) {
    throw new CalcError(`${what} does not produce a finite number`);
  }
  return value;
}

const floatOps = {
  num: (node) => node.value,

  variable(name, value) {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new CalcError(`Variable "${name}" is not a number`);
    }
    return value;
  },

  unary: (op, v) => (op === '-' ? -v : v),

  binary(op, l, r) {
    switch (op) {
      case '+':
        return checkFinite(l + r, `"${l} + ${r}"`);
      case '-':
        return checkFinite(l - r, `"${l} - ${r}"`);
      case '*':
        return checkFinite(l * r, `"${l} * ${r}"`);
      case '/':
        if (r === 0) throw new CalcError('Division by zero');
        return checkFinite(l / r, `"${l} / ${r}"`);
      case '^':
        return checkFinite(l ** r, `"${l} ^ ${r}"`);
    }
    throw new CalcError(`Unknown operator "${op}"`);
  },

  builtin: (name, args) => checkFinite(BUILTINS[name].fn(...args), `"${name}(${args.join(', ')})"`),
};

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function checkArity(name, got, min, max) {
  if (got >= min && got <= max) return;
  const expected =
    min === max ? plural(min, 'argument') : `at least ${plural(min, 'argument')}`;
  throw new CalcError(`Function "${name}" expects ${expected} but got ${got}`);
}

function callFunction(name, args, vars, funcs, depth, ops) {
  if (isBuiltin(name)) {
    const { min, max } = BUILTINS[name];
    checkArity(name, args.length, min, max);
    return ops.builtin(name, args);
  }
  if (Object.hasOwn(funcs, name)) {
    const { params, body } = funcs[name];
    checkArity(name, args.length, params.length, params.length);
    if (depth >= MAX_CALL_DEPTH) {
      throw new CalcError(`Maximum call depth (${MAX_CALL_DEPTH}) exceeded in "${name}"`);
    }
    const scope = Object.assign(Object.create(null), vars);
    params.forEach((param, index) => {
      scope[param] = args[index];
    });
    return evalNode(body, scope, funcs, depth + 1, ops);
  }
  throw new CalcError(`Undefined function "${name}"`);
}

function evalNode(ast, vars, funcs, depth, ops) {
  switch (ast?.type) {
    case 'num':
      return ops.num(ast);
    case 'var':
      if (!Object.hasOwn(vars, ast.name)) {
        throw new CalcError(`Undefined variable "${ast.name}"`);
      }
      return ops.variable(ast.name, vars[ast.name]);
    case 'unary':
      return ops.unary(ast.op, evalNode(ast.arg, vars, funcs, depth, ops));
    case 'binary': {
      const l = evalNode(ast.left, vars, funcs, depth, ops);
      const r = evalNode(ast.right, vars, funcs, depth, ops);
      return ops.binary(ast.op, l, r);
    }
    case 'call': {
      const args = ast.args.map((arg) => evalNode(arg, vars, funcs, depth, ops));
      return callFunction(ast.name, args, vars, funcs, depth, ops);
    }
    case 'define':
      throw new CalcError('Cannot evaluate a function definition; use Calculator#run');
  }
  throw new CalcError('Invalid expression tree');
}

/**
 * Evaluates an AST (as returned by parse) with the given variables and
 * user-defined functions ({ name: { params: string[], body: AST } }).
 * With { exact: true } arithmetic is exact and the result is a Fraction.
 */
export function evaluate(ast, vars = {}, funcs = {}, options = {}) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('Expected variables to be an object');
  }
  if (funcs === null || typeof funcs !== 'object') {
    throw new TypeError('Expected functions to be an object');
  }
  if (options === null || typeof options !== 'object') {
    throw new TypeError('Expected options to be an object');
  }
  return evalNode(ast, vars, funcs, 0, options.exact ? exactOps : floatOps);
}

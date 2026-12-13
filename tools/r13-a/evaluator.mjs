// Evaluator: AST -> number.
//
// Built-in functions: sin, cos, sqrt (one argument) and min, max (one or more).
// User-defined functions are passed in as a table { name: { params, body } };
// their bodies see their own parameters plus the caller's variables and are
// looked up when called.

import { CalcError } from './errors.mjs';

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

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function checkArity(name, got, min, max) {
  if (got >= min && got <= max) return;
  const expected =
    min === max ? plural(min, 'argument') : `at least ${plural(min, 'argument')}`;
  throw new CalcError(`Function "${name}" expects ${expected} but got ${got}`);
}

function callFunction(name, args, vars, funcs, depth) {
  if (isBuiltin(name)) {
    const { min, max, fn } = BUILTINS[name];
    checkArity(name, args.length, min, max);
    return checkFinite(fn(...args), `"${name}(${args.join(', ')})"`);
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
    return evalNode(body, scope, funcs, depth + 1);
  }
  throw new CalcError(`Undefined function "${name}"`);
}

function evalNode(ast, vars, funcs, depth) {
  switch (ast?.type) {
    case 'num':
      return ast.value;
    case 'var': {
      if (!Object.hasOwn(vars, ast.name)) {
        throw new CalcError(`Undefined variable "${ast.name}"`);
      }
      const value = vars[ast.name];
      if (typeof value !== 'number' || Number.isNaN(value)) {
        throw new CalcError(`Variable "${ast.name}" is not a number`);
      }
      return value;
    }
    case 'unary': {
      const v = evalNode(ast.arg, vars, funcs, depth);
      return ast.op === '-' ? -v : v;
    }
    case 'binary': {
      const l = evalNode(ast.left, vars, funcs, depth);
      const r = evalNode(ast.right, vars, funcs, depth);
      switch (ast.op) {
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
      throw new CalcError(`Unknown operator "${ast.op}"`);
    }
    case 'call': {
      const args = ast.args.map((arg) => evalNode(arg, vars, funcs, depth));
      return callFunction(ast.name, args, vars, funcs, depth);
    }
    case 'define':
      throw new CalcError('Cannot evaluate a function definition; use Calculator#run');
  }
  throw new CalcError('Invalid expression tree');
}

/**
 * Evaluates an AST (as returned by parse) with the given variables and
 * user-defined functions ({ name: { params: string[], body: AST } }).
 */
export function evaluate(ast, vars = {}, funcs = {}) {
  if (vars === null || typeof vars !== 'object') {
    throw new TypeError('Expected variables to be an object');
  }
  if (funcs === null || typeof funcs !== 'object') {
    throw new TypeError('Expected functions to be an object');
  }
  return evalNode(ast, vars, funcs, 0);
}

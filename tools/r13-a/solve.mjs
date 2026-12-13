// Analysis and numeric solving on top of the calculator.
//
//   variables(src|ast)           free variable names, sorted
//   compile(src|ast, options)    parse once, evaluate many times
//   bisect(src, options)         root in a bracketing interval
//   newton(src, options)         root from a starting guess (uses the symbolic derivative)
//   findRoots(src, options)      every root found by scanning an interval
//
// The solvers also take vars (values of other variables) and funcs (user-defined
// functions, as in evaluate). Wherever a source string is accepted for solving it may be an equation with a
// single "=", such as "x^2 = 2", which is solved as x^2 - 2 = 0.

import { CalcError } from './errors.mjs';
import { parse, parseStatement } from './parser.mjs';
import { evaluate } from './evaluator.mjs';
import { differentiate } from './derivative.mjs';

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function collectVariables(node, bound, found) {
  switch (node?.type) {
    case 'num':
      return;
    case 'var':
      if (!bound.has(node.name)) found.add(node.name);
      return;
    case 'unary':
      collectVariables(node.arg, bound, found);
      return;
    case 'binary':
      collectVariables(node.left, bound, found);
      collectVariables(node.right, bound, found);
      return;
    case 'call':
      for (const arg of node.args) collectVariables(arg, bound, found);
      return;
    case 'define':
      collectVariables(node.body, new Set([...bound, ...node.params]), found);
      return;
  }
  throw new CalcError('Invalid expression tree');
}

/** Free variables of an expression (or definition), sorted. Function names are not variables. */
export function variables(source) {
  const ast = typeof source === 'string' ? parseStatement(source) : source;
  const found = new Set();
  collectVariables(ast, new Set(), found);
  return [...found].sort();
}

/** Parses once and returns fn(vars) -> value, with fn.variables and fn.ast attached. */
export function compile(source, options = {}) {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('Expected options to be an object');
  }
  const ast = typeof source === 'string' ? parse(source) : source;
  const funcs = options.funcs ?? {};
  const fn = (vars = {}) => evaluate(ast, vars, funcs, { exact: Boolean(options.exact) });
  fn.ast = ast;
  fn.variables = variables(ast);
  return fn;
}

// "lhs = rhs" becomes lhs - rhs; plain expressions are used as they are.
function toExpression(source) {
  if (typeof source !== 'string') return source;
  const parts = source.split('=');
  if (parts.length === 1) return parse(source);
  if (parts.length > 2) throw new CalcError('An equation has exactly one "="');
  return { type: 'binary', op: '-', left: parse(parts[0]), right: parse(parts[1]) };
}

function checkNumber(value, what) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CalcError(`Expected ${what} to be a finite number`);
  }
  return value;
}

function prepare(source, options, required) {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('Expected options to be an object');
  }
  const { variable = 'x', vars = {}, funcs = {}, tolerance = 1e-12 } = options;
  if (typeof variable !== 'string' || !NAME_RE.test(variable)) {
    throw new CalcError(`Invalid variable name ${JSON.stringify(variable)}`);
  }
  if (vars === null || typeof vars !== 'object') throw new TypeError('Expected vars to be an object');
  if (funcs === null || typeof funcs !== 'object') throw new TypeError('Expected funcs to be an object');
  checkNumber(tolerance, 'tolerance');
  for (const name of required) checkNumber(options[name], `"${name}"`);
  const ast = toExpression(source);
  const f = (x) => {
    const scope = Object.assign(Object.create(null), vars);
    scope[variable] = x;
    return evaluate(ast, scope, funcs);
  };
  return { ast, f, variable, tolerance, funcs };
}

function bisectCore(f, a, b, fa, tolerance, maxIterations) {
  for (let i = 0; i < maxIterations; i++) {
    const mid = a + (b - a) / 2;
    const fm = f(mid);
    if (fm === 0 || (b - a) / 2 < tolerance * Math.max(1, Math.abs(mid))) return mid;
    if (fm < 0 === fa < 0) {
      a = mid;
      fa = fm;
    } else {
      b = mid;
    }
  }
  return a + (b - a) / 2;
}

/** Finds a root in [from, to] by bisection; f must change sign (or be zero) over the interval. */
export function bisect(source, options = {}) {
  const { f, tolerance } = prepare(source, options, ['from', 'to']);
  let { from: a, to: b } = options;
  if (a > b) [a, b] = [b, a];
  const fa = f(a);
  if (fa === 0) return a;
  const fb = f(b);
  if (fb === 0) return b;
  if (fa < 0 === fb < 0) {
    throw new CalcError(`The function has the same sign at both ends of [${a}, ${b}]`);
  }
  return bisectCore(f, a, b, fa, tolerance, options.maxIterations ?? 200);
}

/** Finds a root from a starting guess with Newton's method, using the symbolic derivative. */
export function newton(source, options = {}) {
  const { ast, f, variable, tolerance, funcs } = prepare(source, options, ['guess']);
  const maxIterations = options.maxIterations ?? 100;
  const df = differentiate(ast, variable);
  const { vars = {} } = options;
  const slope = (x) => {
    const scope = Object.assign(Object.create(null), vars);
    scope[variable] = x;
    return evaluate(df, scope, funcs);
  };
  let x = options.guess;
  for (let i = 0; i < maxIterations; i++) {
    const fx = f(x);
    if (fx === 0) return x;
    const dfx = slope(x);
    if (dfx === 0) throw new CalcError(`The derivative is zero at ${variable} = ${x}`);
    const step = fx / dfx;
    x -= step;
    if (!Number.isFinite(x)) throw new CalcError('Newton iteration diverged');
    if (Math.abs(step) < tolerance * Math.max(1, Math.abs(x))) return x;
  }
  throw new CalcError(`Did not converge after ${maxIterations} iterations`);
}

/**
 * Scans [from, to] in `steps` intervals and returns every root found, ascending.
 * Poles (such as 1/x at 0) and points where the function cannot be evaluated are not roots.
 */
export function findRoots(source, options = {}) {
  const { f, tolerance } = prepare(source, options, ['from', 'to']);
  const { from, to, steps = 1000 } = options;
  if (!Number.isInteger(steps) || steps < 1) throw new CalcError('Expected steps to be a positive integer');
  if (from >= to) throw new CalcError('Expected "from" to be less than "to"');

  const safe = (x) => {
    try {
      const y = f(x);
      return Number.isFinite(y) ? y : null;
    } catch (error) {
      if (error instanceof CalcError) return null;
      throw error;
    }
  };

  const xs = Array.from({ length: steps + 1 }, (_, i) => (i === steps ? to : from + ((to - from) * i) / steps));
  const ys = xs.map(safe);
  const roots = [];
  ys.forEach((y, i) => {
    if (y === 0) roots.push(xs[i]);
  });
  for (let i = 0; i < steps; i++) {
    const [ya, yb] = [ys[i], ys[i + 1]];
    if (ya === null || yb === null || ya === 0 || yb === 0 || ya < 0 === yb < 0) continue;
    let root;
    try {
      root = bisectCore((x) => f(x), xs[i], xs[i + 1], ya, tolerance, 200);
    } catch (error) {
      if (error instanceof CalcError) continue;
      throw error;
    }
    const residual = safe(root);
    if (residual !== null && Math.abs(residual) <= 1e-6 * Math.max(Math.abs(ya), Math.abs(yb))) roots.push(root);
  }
  roots.sort((p, q) => p - q);
  return roots.filter((r, i) => i === 0 || Math.abs(r - roots[i - 1]) > 1e-9 * Math.max(1, Math.abs(r)));
}

// Numerical analysis on expressions: integration and root finding.
//
//   integrate(expr, a, b, options)   definite integral (composite Simpson rule)
//   bisect(expr, a, b, options)      root inside a bracket where the sign changes
//   newton(expr, guess, options)     root by Newton's method (uses differentiate)
//   roots(expr, options)             every root found by scanning an interval
//
// `expr` is source text or a parsed AST (not a function definition). Options
// shared by all of them: `variable` (default "x"), `vars` (other variables) and
// `functions` (a Map of user-defined functions). Problems in the expression
// itself (division by zero, unknown names, ...) surface as CalcEvalError.
import { CalcEvalError, evaluate } from './evaluator.mjs';
import { parse } from './parser.mjs';
import { differentiate } from './symbolic.mjs';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function prepare(input, { variable = 'x', vars = {}, functions = new Map() } = {}) {
  if (typeof variable !== 'string' || !IDENT.test(variable)) {
    throw new TypeError('variable must be an identifier');
  }
  const ast = typeof input === 'string' ? parse(input) : input;
  if (!ast || typeof ast !== 'object' || ast.type === 'def') {
    throw new TypeError('expression must be source text or an AST (not a function definition)');
  }
  const scope = { ...vars };
  const f = (x) => {
    scope[variable] = x;
    return evaluate(ast, scope, functions);
  };
  return { ast, f, variable };
}

// Errors that only mean "the expression has no value at this point" (as
// opposed to mistakes such as an unknown variable, which must not be hidden).
export const isDomainError = (e) =>
  e instanceof CalcEvalError && /^Division by zero$|^Result of .+ is not a finite number$/.test(e.message);

function requireFinite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
}

// Composite Simpson rule with `intervals` subintervals (an even number, default
// 1000). Exact for polynomials up to degree 3.
export function integrate(input, a, b, options = {}) {
  requireFinite(a, 'a');
  requireFinite(b, 'b');
  const { intervals = 1000 } = options;
  if (!Number.isInteger(intervals) || intervals < 2 || intervals % 2 !== 0) {
    throw new RangeError('intervals must be an even integer of at least 2');
  }
  const { f } = prepare(input, options);
  if (a === b) return 0;
  const h = (b - a) / intervals;
  let sum = f(a) + f(b);
  for (let i = 1; i < intervals; i++) {
    sum += (i % 2 === 1 ? 4 : 2) * f(a + i * h);
  }
  const result = (sum * h) / 3;
  if (!Number.isFinite(result)) throw new CalcEvalError('Integral is not a finite number');
  return result;
}

// Bisection on [a, b]; f(a) and f(b) must have opposite signs (or one must be 0).
export function bisect(input, a, b, options = {}) {
  requireFinite(a, 'a');
  requireFinite(b, 'b');
  const { tolerance = 1e-12, maxIterations = 200 } = options;
  const { f } = prepare(input, options);
  let lo = Math.min(a, b);
  let hi = Math.max(a, b);
  const flo = f(lo);
  if (flo === 0) return lo;
  const fhi = f(hi);
  if (fhi === 0) return hi;
  if (Math.sign(flo) === Math.sign(fhi)) {
    throw new CalcEvalError(`Expression has the same sign at both ends of [${lo}, ${hi}]`);
  }
  let sign = Math.sign(flo);
  for (let i = 0; i < maxIterations && hi - lo > tolerance; i++) {
    const mid = lo + (hi - lo) / 2;
    const fm = f(mid);
    if (fm === 0) return mid;
    if (Math.sign(fm) === sign) lo = mid;
    else hi = mid;
  }
  return lo + (hi - lo) / 2;
}

// Newton's method from `guess`, using the symbolic derivative.
export function newton(input, guess, options = {}) {
  requireFinite(guess, 'guess');
  const { tolerance = 1e-12, maxIterations = 50 } = options;
  const { ast, f, variable } = prepare(input, options);
  const { f: df } = prepare(differentiate(ast, variable), options);
  let x = guess;
  for (let i = 0; i < maxIterations; i++) {
    const fx = f(x);
    if (fx === 0) return x;
    const slope = df(x);
    if (slope === 0) throw new CalcEvalError(`Derivative is zero at ${variable} = ${x}`);
    const step = fx / slope;
    x -= step;
    if (!Number.isFinite(x)) throw new CalcEvalError('Newton iteration diverged');
    if (Math.abs(step) <= tolerance * (1 + Math.abs(x))) return x;
  }
  throw new CalcEvalError(`Newton iteration did not converge in ${maxIterations} steps`);
}

// Scans [from, to] at `samples` + 1 points and refines every sign change with
// bisection; exact zeros at sample points count too. Points where the
// expression has no value (division by zero, sqrt of a negative number, ...) are skipped, and sign changes caused
// by poles (like 1/x at 0) are discarded. Roots that only touch zero without
// crossing it (like x^2 at 0) are found only if a sample lands on them.
export function roots(input, options = {}) {
  const { from = -100, to = 100, samples = 1000, tolerance = 1e-12 } = options;
  requireFinite(from, 'from');
  requireFinite(to, 'to');
  if (!Number.isInteger(samples) || samples < 1) throw new RangeError('samples must be a positive integer');
  if (from >= to) throw new RangeError('from must be less than to');
  const { f } = prepare(input, options);

  const value = (x) => {
    try {
      return f(x);
    } catch (e) {
      if (isDomainError(e)) return undefined;
      throw e;
    }
  };

  const found = [];
  let prevX;
  let prevY;
  for (let i = 0; i <= samples; i++) {
    const x = i === samples ? to : from + ((to - from) * i) / samples;
    const y = value(x);
    if (y === 0) {
      found.push(x);
    } else if (y !== undefined && prevY !== undefined && prevY !== 0 && Math.sign(y) !== Math.sign(prevY)) {
      try {
        const r = bisect(input, prevX, x, { ...options, tolerance });
        const residual = value(r);
        if (residual !== undefined && Math.abs(residual) <= Math.min(Math.abs(y), Math.abs(prevY))) {
          found.push(r);
        }
      } catch (e) {
        if (!isDomainError(e)) throw e;
      }
    }
    prevX = x;
    prevY = y;
  }
  found.sort((p, q) => p - q);
  return found.filter((r, i) => i === 0 || Math.abs(r - found[i - 1]) > 1e-9);
}

// Calculus on top of the calculator.
//
//   integrate(src, { from, to })            definite integral (adaptive Simpson)
//   taylorSeries(ast, { at, order })        Taylor polynomial as an AST
//   taylor(src, { at, order })              the same, as text
//
// Taylor coefficients are f^(k)(at) / k!, computed from the symbolic derivatives
// (derivative.mjs). By default they are exact Fractions, so sin(x) gives
// "x - x ^ 3 / 6 + x ^ 5 / 120"; pass { exact: false } for floating point
// coefficients, which also allows expansion points where sin or cos have no
// exact value.

import { CalcError } from './errors.mjs';
import { evaluate } from './evaluator.mjs';
import { differentiate } from './derivative.mjs';
import { Fraction } from './fraction.mjs';
import { unparse } from './format.mjs';
import { parse } from './parser.mjs';

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_EVALUATIONS = 2_000_000;
const MAX_ORDER = 20;
const PANELS = 16;

function checkFinite(value, what) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CalcError(`Expected ${what} to be a finite number`);
  }
  return value;
}

function readCommon(options) {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('Expected options to be an object');
  }
  const { variable = 'x', vars = {}, funcs = {} } = options;
  if (typeof variable !== 'string' || !NAME_RE.test(variable)) {
    throw new CalcError(`Invalid variable name ${JSON.stringify(variable)}`);
  }
  if (vars === null || typeof vars !== 'object') throw new TypeError('Expected vars to be an object');
  if (funcs === null || typeof funcs !== 'object') throw new TypeError('Expected funcs to be an object');
  return { variable, vars, funcs };
}

// ------------------------------------------------------------- integrate

/**
 * Definite integral of an expression over [from, to] by adaptive Simpson
 * quadrature (the interval is first cut into 16 panels so that symmetric
 * integrands such as sin over a full period are not mistaken for zero).
 * `tolerance` is an absolute error target (default 1e-10).
 * The integrand must be defined everywhere it is sampled.
 */
export function integrate(source, options = {}) {
  const { variable, vars, funcs } = readCommon(options);
  const { tolerance = 1e-10, maxDepth = 40 } = options;
  let a = checkFinite(options.from, '"from"');
  let b = checkFinite(options.to, '"to"');
  if (typeof tolerance !== 'number' || !(tolerance > 0) || !Number.isFinite(tolerance)) {
    throw new CalcError('Expected "tolerance" to be a positive number');
  }
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > 60) {
    throw new CalcError('Expected "maxDepth" to be an integer from 1 to 60');
  }
  const ast = typeof source === 'string' ? parse(source) : source;

  let evaluations = 0;
  const f = (x) => {
    if (++evaluations > MAX_EVALUATIONS) throw new CalcError('Integration did not converge (too many evaluations)');
    const scope = Object.assign(Object.create(null), vars);
    scope[variable] = x;
    try {
      return evaluate(ast, scope, funcs);
    } catch (error) {
      if (error instanceof CalcError) throw new CalcError(`${error.message} (at ${variable} = ${x})`);
      throw error;
    }
  };

  if (a === b) return 0;
  let sign = 1;
  if (a > b) {
    [a, b] = [b, a];
    sign = -1;
  }

  const simpson = (fa, fm, fb, lo, hi) => ((hi - lo) / 6) * (fa + 4 * fm + fb);
  const refine = (lo, hi, fa, fm, fb, whole, tol, depth) => {
    const mid = (lo + hi) / 2;
    const flm = f((lo + mid) / 2);
    const frm = f((mid + hi) / 2);
    const left = simpson(fa, flm, fm, lo, mid);
    const right = simpson(fm, frm, fb, mid, hi);
    const delta = left + right - whole;
    const floor = 1e-14 * Math.max(1, Math.abs(whole)); // rounding noise cannot be refined away
    if (depth <= 0 || Math.abs(delta) <= 15 * Math.max(tol, floor)) return left + right + delta / 15;
    return (
      refine(lo, mid, fa, flm, fm, left, tol / 2, depth - 1) + refine(mid, hi, fm, frm, fb, right, tol / 2, depth - 1)
    );
  };

  const width = (b - a) / PANELS;
  let total = 0;
  for (let i = 0; i < PANELS; i++) {
    const lo = a + i * width;
    const hi = i === PANELS - 1 ? b : lo + width;
    const fa = f(lo);
    const fm = f((lo + hi) / 2);
    const fb = f(hi);
    total += refine(lo, hi, fa, fm, fb, simpson(fa, fm, fb, lo, hi), tolerance / PANELS, maxDepth);
  }
  return sign * total;
}

// ----------------------------------------------------------------- taylor

const num = (value) => ({ type: 'num', value });
const bin = (op, left, right) => ({ type: 'binary', op, left, right });

// An integer literal that stays exact however large it is.
function intNode(value) {
  const node = num(Number(value));
  Object.defineProperty(node, 'raw', { value: value.toString() });
  return node;
}

function factorial(n) {
  let result = 1n;
  for (let i = 2n; i <= BigInt(n); i++) result *= i;
  return result;
}

/**
 * The Taylor polynomial of `ast` around `at` (default 0) up to `order`
 * (default 5, at most 20), as an AST in powers of (variable - at).
 * Options: variable, at, order, exact (default true), vars, funcs.
 */
export function taylorSeries(ast, options = {}) {
  const { variable, vars, funcs } = readCommon(options);
  const { order = 5, exact = true } = options;
  if (!Number.isInteger(order) || order < 0 || order > MAX_ORDER) {
    throw new CalcError(`Expected "order" to be an integer from 0 to ${MAX_ORDER}`);
  }
  let point;
  try {
    point = exact ? Fraction.from(options.at ?? 0) : checkFinite(options.at ?? 0, '"at"');
  } catch (error) {
    if (error instanceof CalcError) throw error;
    throw new CalcError('Expected "at" to be a finite number');
  }

  const scope = Object.assign(Object.create(null), vars);
  scope[variable] = point;

  // Coefficient k is f^(k)(at) / k!.
  const coefficients = [];
  let derived = ast;
  for (let k = 0; k <= order; k++) {
    if (k > 0) derived = differentiate(derived, variable);
    const value = evaluate(derived, scope, funcs, { exact });
    coefficients.push(exact ? value.div(new Fraction(factorial(k))) : value / Number(factorial(k)));
  }

  // The (x - at) factor, written as x when at = 0 and (x + |at|) when at < 0.
  const pointNode = (p) => (exact ? bin('/', intNode(p.numerator), intNode(p.denominator)) : num(Number(p.toPrecision(12))));
  const atMagnitude = exact ? point.abs() : Math.abs(point);
  const atIsInteger = exact && point.isInteger();
  const shift = atIsInteger ? intNode(atMagnitude.numerator) : pointNode(atMagnitude);
  const atSign = exact ? point.sign() : Math.sign(point);
  const base = atSign === 0 ? { type: 'var', name: variable } : bin(atSign > 0 ? '-' : '+', { type: 'var', name: variable }, shift);
  const power = (k) => (k === 1 ? base : bin('^', base, num(k)));

  let result = null;
  coefficients.forEach((c, k) => {
    let negative;
    let term;
    if (exact) {
      if (c.isZero()) return;
      negative = c.sign() < 0;
      const p = c.abs().numerator;
      const q = c.denominator;
      const top = k === 0 ? intNode(p) : p === 1n ? power(k) : bin('*', intNode(p), power(k));
      term = q === 1n ? top : bin('/', top, intNode(q));
    } else {
      const magnitude = Number(Math.abs(c).toPrecision(12));
      if (magnitude === 0) return;
      negative = c < 0;
      term = k === 0 ? num(magnitude) : magnitude === 1 ? power(k) : bin('*', num(magnitude), power(k));
    }
    if (result === null) result = negative ? { type: 'unary', op: '-', arg: term } : term;
    else result = bin(negative ? '-' : '+', result, term);
  });
  return result ?? num(0);
}

/** Taylor polynomial of an expression given as text, returned as text. */
export function taylor(source, options = {}) {
  const { printOptions, ...rest } = options ?? {};
  return unparse(taylorSeries(parse(source), rest), printOptions);
}

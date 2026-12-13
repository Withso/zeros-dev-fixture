// Numeric analysis on calculator expressions: root finding and definite integration.
//
//   findRoot("x^2 - 2", { guess: 1 })              // 1.4142135623730951   (Newton's method)
//   findRoot("x^3 - x - 2", { bracket: [1, 2] })   // 1.5213797068045676   (bisection)
//   integrate("sin(x)", "x", 0, Math.PI)           // 2                    (adaptive Simpson)
//
// Expressions are evaluated in floating point with the usual `vars` and `funcs`
// (user-defined functions); the unknown is the `variable` ("x" unless told otherwise).

import { CalcError } from "./errors.mjs";
import { parse } from "./parser.mjs";
import { evaluate } from "./evaluator.mjs";
import { derivative } from "./derivative.mjs";

const MAX_DEPTH = 50;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function checkVariable(variable) {
  if (typeof variable !== "string" || !IDENTIFIER.test(variable)) {
    throw new TypeError("expected a variable name");
  }
}

function checkFinite(value, what) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`expected ${what} to be a finite number`);
  }
}

function checkPositive(value, what) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new TypeError(`expected ${what} to be a positive number`);
  }
}

function toAst(input) {
  const ast = typeof input === "string" ? parse(input) : input;
  if (ast?.type === "def") throw new CalcError("Expected an expression, not a definition");
  return ast;
}

// Returns t => value of `ast` with `variable` bound to t. Non-finite values are errors.
function compile(ast, variable, vars, funcs) {
  const scope = Object.assign(Object.create(null), vars);
  return (t) => {
    scope[variable] = t;
    const value = evaluate(ast, scope, funcs);
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new CalcError(`Expression is not finite at ${variable} = ${t}`);
    }
    return value;
  };
}

// Finds a root of `input` (source text or AST) in `variable`. Give either
//   guess:   a starting point for Newton's method (uses the symbolic derivative, or a
//            finite difference when the expression cannot be differentiated), or
//   bracket: [a, b] with a sign change, solved by bisection.
// `tolerance` bounds the relative error of the result (default 1e-12 for Newton, 1e-15 for bisection).
// Throws CalcError when no root is found, TypeError for bad options.
export function findRoot(
  input,
  { variable = "x", guess, bracket, vars = {}, funcs = {}, tolerance, maxIterations = 100 } = {},
) {
  checkVariable(variable);
  if (tolerance !== undefined) checkPositive(tolerance, "tolerance");
  if (!Number.isInteger(maxIterations) || maxIterations < 1) {
    throw new TypeError("expected maxIterations to be a positive integer");
  }
  if ((guess === undefined) === (bracket === undefined)) {
    throw new TypeError("provide exactly one of guess and bracket");
  }
  const ast = toAst(input);
  const f = compile(ast, variable, vars, funcs);
  return bracket === undefined
    ? newton(ast, f, guess, { variable, vars, funcs, tolerance: tolerance ?? 1e-12, maxIterations })
    : bisect(f, bracket, { tolerance: tolerance ?? 1e-15, maxIterations });
}

function newton(ast, f, guess, { variable, vars, funcs, tolerance, maxIterations }) {
  checkFinite(guess, "guess");
  let slope;
  try {
    slope = compile(derivative(ast, variable), variable, vars, funcs);
  } catch (e) {
    if (!(e instanceof CalcError)) throw e;
    // Not differentiable symbolically (min, max, user functions): central difference.
    slope = (t) => {
      const h = 1e-6 * (1 + Math.abs(t));
      return (f(t + h) - f(t - h)) / (2 * h);
    };
  }
  let x = guess;
  for (let i = 0; i < maxIterations; i++) {
    const fx = f(x);
    if (fx === 0) return x;
    const dfx = slope(x);
    if (dfx === 0) throw new CalcError(`Derivative is zero at ${variable} = ${x}`);
    const step = fx / dfx;
    x -= step;
    if (!Number.isFinite(x)) throw new CalcError("Newton's method diverged");
    if (Math.abs(step) <= tolerance * (1 + Math.abs(x))) return x;
  }
  throw new CalcError(`Did not converge after ${maxIterations} iterations`);
}

function bisect(f, bracket, { tolerance, maxIterations }) {
  if (!Array.isArray(bracket) || bracket.length !== 2) {
    throw new TypeError("expected bracket to be [a, b]");
  }
  checkFinite(bracket[0], "bracket[0]");
  checkFinite(bracket[1], "bracket[1]");
  if (bracket[0] === bracket[1]) throw new TypeError("expected the bracket ends to differ");
  let [a, b] = bracket[0] < bracket[1] ? bracket : [bracket[1], bracket[0]];
  const fa = f(a);
  const fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (Math.sign(fa) === Math.sign(fb)) {
    throw new CalcError("The expression does not change sign on the bracket");
  }
  const limit = Math.min(Math.abs(fa), Math.abs(fb));
  let lo = fa;
  // Bisection needs about log2(width / tolerance) steps, so allow at least 200.
  for (let i = 0; i < Math.max(maxIterations, 200); i++) {
    const mid = a + (b - a) / 2;
    const fm = f(mid);
    if (fm === 0 || (b - a) / 2 <= tolerance * (1 + Math.abs(mid))) {
      if (Math.abs(fm) > limit) throw new CalcError("The sign change is a discontinuity, not a root");
      return mid;
    }
    if (Math.sign(fm) === Math.sign(lo)) {
      a = mid;
      lo = fm;
    } else {
      b = mid;
    }
  }
  throw new CalcError("Bisection did not converge");
}

// Definite integral of `input` (source text or AST) over `variable` from a to b, by
// adaptive Simpson quadrature. Bounds may be given in either order. Singularities
// inside the interval make it fail with a CalcError rather than return a wrong value.
export function integrate(
  input,
  variable,
  a,
  b,
  { vars = {}, funcs = {}, tolerance = 1e-10, maxEvaluations = 200_000 } = {},
) {
  checkVariable(variable);
  checkFinite(a, "the lower bound");
  checkFinite(b, "the upper bound");
  checkPositive(tolerance, "tolerance");
  if (!Number.isInteger(maxEvaluations) || maxEvaluations < 1) {
    throw new TypeError("expected maxEvaluations to be a positive integer");
  }
  const ast = toAst(input);
  const raw = compile(ast, variable, vars, funcs);
  if (a === b) {
    raw(a); // still report errors in the expression
    return 0;
  }
  if (a > b) return -integrate(ast, variable, b, a, { vars, funcs, tolerance, maxEvaluations });

  let evaluations = 0;
  const f = (t) => {
    if (++evaluations > maxEvaluations) {
      throw new CalcError(`Integral did not converge within ${maxEvaluations} evaluations`);
    }
    return raw(t);
  };
  const simpson = (lo, hi, flo, fmid, fhi) => ((hi - lo) / 6) * (flo + 4 * fmid + fhi);

  function adaptive(lo, hi, flo, fmid, fhi, whole, tol, depth) {
    const mid = (lo + hi) / 2;
    const fl = f((lo + mid) / 2);
    const fr = f((mid + hi) / 2);
    const left = simpson(lo, mid, flo, fl, fmid);
    const right = simpson(mid, hi, fmid, fr, fhi);
    const delta = left + right - whole;
    const floor = 1e-15 * (Math.abs(left) + Math.abs(right)); // below this, rounding dominates
    if (Math.abs(delta) <= 15 * Math.max(tol, floor)) return left + right + delta / 15;
    if (depth === 0) {
      throw new CalcError(`Integral did not converge near ${variable} = ${mid}; the expression may have a singularity`);
    }
    return (
      adaptive(lo, mid, flo, fl, fmid, left, tol / 2, depth - 1) +
      adaptive(mid, hi, fmid, fr, fhi, right, tol / 2, depth - 1)
    );
  }

  // Start from 16 panels so a coincidental agreement on the whole interval cannot stop the search early.
  const PANELS = 16;
  const width = (b - a) / PANELS;
  let total = 0;
  let flo = f(a);
  for (let i = 0; i < PANELS; i++) {
    const lo = a + i * width;
    const hi = i === PANELS - 1 ? b : lo + width;
    const fmid = f((lo + hi) / 2);
    const fhi = f(hi);
    total += adaptive(lo, hi, flo, fmid, fhi, simpson(lo, hi, flo, fmid, fhi), tolerance / PANELS, MAX_DEPTH);
    flo = fhi;
  }
  return total;
}

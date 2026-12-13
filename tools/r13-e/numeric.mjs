// Numerical analysis on expressions: definite integrals and root finding.
//
//   integrate('x^2', 0, 3)                      9
//   findRoot('cos(x) = x', { guess: 1 })        0.7390851332151607
//   findRoots('x^3 - x', { from: -2, to: 2 })   [-1, 0, 1]
//
// Expressions are strings or syntax trees in a single variable (default x); other variables
// come from options.vars and user-defined functions from options.functions. Everything runs in
// float mode. Problems the numerics cannot solve (a non-finite value, no sign change,
// no convergence) throw NumericError; evaluation errors such as division by zero propagate.

import { CalcError, DifferentiationError, NumericError, ParseError } from './errors.mjs';
import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';
import { differentiate } from './calculus.mjs';

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function checkVariable(variable) {
  if (typeof variable !== 'string' || !IDENTIFIER.test(variable)) {
    throw new TypeError('variable must be an identifier name');
  }
}

function checkNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
}

function checkPositive(value, name) {
  if (typeof value !== 'number' || !(value > 0) || !Number.isFinite(value)) {
    throw new RangeError(`${name} must be a positive number`);
  }
}

// A tree for `expr`. For root finding, "lhs = rhs" means lhs - rhs.
function toTree(expr, { allowEquation }) {
  if (typeof expr !== 'string') {
    if (expr === null || typeof expr !== 'object') throw new TypeError('expression must be a string or a syntax tree');
    if (expr.type === 'def') throw new NumericError('cannot use a function definition as an expression');
    return expr;
  }
  if (allowEquation && expr.includes('=')) {
    const sides = expr.split('=');
    if (sides.length !== 2) throw new ParseError('an equation may contain only one =');
    return { type: 'binary', op: '-', left: parse(sides[0]), right: parse(sides[1]) };
  }
  const tree = parse(expr);
  if (tree.type === 'def') throw new NumericError('cannot use a function definition as an expression');
  return tree;
}

// The expression as a JavaScript function of the variable; rejects non-finite values.
function compile(tree, { variable, vars, functions }, onCall = () => {}) {
  const scope = { ...vars };
  return (x) => {
    onCall();
    scope[variable] = x;
    const y = evaluate(tree, scope, functions);
    if (!Number.isFinite(y)) throw new NumericError(`expression is not finite at ${variable} = ${x}`);
    return y;
  };
}

function commonOptions(options) {
  const { variable = 'x', vars = {}, functions = new Map() } = options;
  checkVariable(variable);
  return { variable, vars, functions };
}

// ---- integrate ------------------------------------------------------------------------

const simpson = (a, b, fa, fm, fb) => ((b - a) / 6) * (fa + 4 * fm + fb);

function adaptiveSimpson(f, a, b, fa, fm, fb, whole, tolerance, depth) {
  const m = (a + b) / 2;
  const flm = f((a + m) / 2);
  const frm = f((m + b) / 2);
  const left = simpson(a, m, fa, flm, fm);
  const right = simpson(m, b, fm, frm, fb);
  const delta = left + right - whole;
  if (depth <= 0 || Math.abs(delta) <= 15 * tolerance) return left + right + delta / 15;
  return (
    adaptiveSimpson(f, a, m, fa, flm, fm, left, tolerance / 2, depth - 1) +
    adaptiveSimpson(f, m, b, fm, frm, fb, right, tolerance / 2, depth - 1)
  );
}

// The definite integral of `expr` from `from` to `to` (adaptive Simpson's rule). Reversed
// bounds negate the result. Options: { variable = 'x', vars, functions, tolerance = 1e-10,
// maxEvaluations = 100000 }.
export function integrate(expr, from, to, options = {}) {
  const { tolerance = 1e-10, maxEvaluations = 100_000 } = options;
  const scope = commonOptions(options);
  checkNumber(from, 'bound');
  checkNumber(to, 'bound');
  checkPositive(tolerance, 'tolerance');
  const tree = toTree(expr, { allowEquation: false });
  if (from === to) return 0;

  let calls = 0;
  const f = compile(tree, scope, () => {
    if (++calls > maxEvaluations) {
      throw new NumericError('integrand is too irregular: evaluation limit reached');
    }
  });
  const [a, b, sign] = from < to ? [from, to, 1] : [to, from, -1];
  const panels = 8; // several starting panels so a coincidentally symmetric start cannot fool the error estimate
  let total = 0;
  for (let i = 0; i < panels; i++) {
    const lo = a + ((b - a) * i) / panels;
    const hi = i === panels - 1 ? b : a + ((b - a) * (i + 1)) / panels;
    const fa = f(lo);
    const fb = f(hi);
    const fm = f((lo + hi) / 2);
    total += adaptiveSimpson(f, lo, hi, fa, fm, fb, simpson(lo, hi, fa, fm, fb), tolerance / panels, 40);
  }
  return sign * total;
}

// ---- roots ----------------------------------------------------------------------------

// The derivative as a function of x: symbolic when possible, otherwise a central difference.
function derivativeOf(tree, f, { variable, vars, functions }) {
  let symbolic = null;
  try {
    symbolic = differentiate(tree, variable);
  } catch (e) {
    if (!(e instanceof DifferentiationError)) throw e;
  }
  const scope = { ...vars };
  return (x) => {
    if (symbolic) {
      try {
        scope[variable] = x;
        const d = evaluate(symbolic, scope, functions);
        if (Number.isFinite(d)) return d;
      } catch (e) {
        if (!(e instanceof CalcError)) throw e;
      }
    }
    const h = 1e-6 * Math.max(1, Math.abs(x));
    return (f(x + h) - f(x - h)) / (2 * h);
  };
}

// Newton's method from a starting guess.
function newton(f, df, guess, tolerance, maxIterations, variable) {
  let x = guess;
  for (let i = 0; i < maxIterations; i++) {
    const fx = f(x);
    if (fx === 0) return x;
    const d = df(x);
    if (!Number.isFinite(d) || d === 0) {
      throw new NumericError(`the derivative is zero at ${variable} = ${x}; try another guess`);
    }
    const next = x - fx / d;
    if (Math.abs(next - x) <= tolerance * Math.max(1, Math.abs(next))) return next;
    x = next;
  }
  throw new NumericError(`no convergence after ${maxIterations} iterations; try another guess`);
}

// Newton's method safeguarded by bisection inside a bracket with a sign change.
function bracketed(f, df, from, to, tolerance, maxIterations) {
  const flo = f(from);
  const fhi = f(to);
  if (flo === 0) return from;
  if (fhi === 0) return to;
  if (flo > 0 === fhi > 0) throw new NumericError(`no sign change on [${from}, ${to}]`);
  let xl = flo < 0 ? from : to; // f(xl) < 0 < f(xh)
  let xh = flo < 0 ? to : from;
  let root = (from + to) / 2;
  let dxOld = Math.abs(to - from);
  let dx = dxOld;
  let fv = f(root);
  let dfv = df(root);
  for (let i = 0; i < maxIterations; i++) {
    if (fv === 0) return root;
    const newtonOutOfRange = ((root - xh) * dfv - fv) * ((root - xl) * dfv - fv) > 0;
    if (newtonOutOfRange || Math.abs(2 * fv) > Math.abs(dxOld * dfv)) {
      dxOld = dx;
      dx = 0.5 * (xh - xl);
      root = xl + dx;
      if (xl === root) return root;
    } else {
      dxOld = dx;
      dx = fv / dfv;
      const previous = root;
      root -= dx;
      if (previous === root) return root;
    }
    if (Math.abs(dx) < tolerance) return root;
    fv = f(root);
    dfv = df(root);
    if (fv < 0) xl = root;
    else xh = root;
  }
  throw new NumericError(`no convergence after ${maxIterations} iterations`);
}

function rootOptions(options) {
  const { tolerance = 1e-12, maxIterations = 200 } = options;
  checkPositive(tolerance, 'tolerance');
  checkPositive(maxIterations, 'maxIterations');
  return { tolerance, maxIterations };
}

// One root of `expr` (or of "lhs = rhs"). With { from, to } it searches that interval, which
// must contain a sign change; otherwise it runs Newton's method from options.guess (default 0).
// Other options: { variable = 'x', vars, functions, tolerance = 1e-12, maxIterations = 200 }.
export function findRoot(expr, options = {}) {
  const scope = commonOptions(options);
  const { tolerance, maxIterations } = rootOptions(options);
  const { from, to, guess = 0 } = options;
  if ((from === undefined) !== (to === undefined)) throw new TypeError('from and to must be given together');
  const tree = toTree(expr, { allowEquation: true });
  const f = compile(tree, scope);
  const df = derivativeOf(tree, f, scope);
  if (from !== undefined) {
    checkNumber(from, 'from');
    checkNumber(to, 'to');
    if (!(from < to)) throw new RangeError('from must be less than to');
    return bracketed(f, df, from, to, tolerance, maxIterations);
  }
  checkNumber(guess, 'guess');
  return newton(f, df, guess, tolerance, maxIterations, scope.variable);
}

// Every root of `expr` in [from, to], found by scanning `samples` steps for sign changes and
// refining each. Roots where the curve touches zero without crossing are found only if a
// sample lands on them. Returns an ascending array.
export function findRoots(expr, options = {}) {
  const scope = commonOptions(options);
  const { tolerance, maxIterations } = rootOptions(options);
  const { from, to, samples = 200 } = options;
  checkNumber(from, 'from');
  checkNumber(to, 'to');
  if (!(from < to)) throw new RangeError('from must be less than to');
  if (!Number.isInteger(samples) || samples < 1) throw new RangeError('samples must be a positive integer');
  const tree = toTree(expr, { allowEquation: true });
  const f = compile(tree, scope);
  const df = derivativeOf(tree, f, scope);

  const points = [];
  for (let i = 0; i <= samples; i++) {
    const x = i === samples ? to : from + ((to - from) * i) / samples;
    try {
      points.push({ x, y: f(x) });
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
      points.push({ x, y: NaN }); // undefined here (domain error, pole, overflow): no root can be bracketed across it
    }
  }

  const roots = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.y === 0) {
      roots.push(p.x);
      continue;
    }
    const q = points[i + 1];
    if (!q || Number.isNaN(p.y) || Number.isNaN(q.y) || q.y === 0 || p.y > 0 === q.y > 0) continue;
    try {
      const root = bracketed(f, df, p.x, q.x, tolerance, maxIterations);
      // a sign change across a pole is not a root
      if (Math.abs(f(root)) <= 1e-6 * (1 + Math.max(Math.abs(p.y), Math.abs(q.y)))) roots.push(root);
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
    }
  }
  roots.sort((a, b) => a - b);
  return roots.filter((r, i) => i === 0 || Math.abs(r - roots[i - 1]) > 1e-9 * (1 + Math.abs(r)));
}

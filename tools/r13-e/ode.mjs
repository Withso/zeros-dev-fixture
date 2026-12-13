// Ordinary differential equations: y' = f(x, y), solved numerically.
//
//   solveOde('y', { to: 1, y0: 1 })                       y' = y, y(0) = 1: the last point is { x: 1, y: 2.71828... }
//   solveOde(['y2', '-y1'], { to: 3, y0: [0, 1] })        a system: y1' = y2, y2' = -y1
//
// `equations` is the right-hand side of each derivative: an expression string or syntax tree, or an
// array of them for a system. The unknowns are called y for a single equation and y1, y2, ... for a
// system (change that with `names`), the independent variable is x (change it with `variable`),
// and other variables and user-defined functions come from `vars` and `functions`.
//
// The result is an array of points { x, y }: y is a number for a single equation (not given as an
// array) and an array for a system. By default every accepted step of an adaptive Dormand-Prince 5(4)
// method is returned; `step` runs fixed classical RK4 steps instead, and `samples` returns evenly
// spaced points, with the adaptive method working in between.
//
// Bad arguments throw TypeError or RangeError. A solution that cannot be computed (a non-finite
// value, a blow-up, the step size collapsing, too many steps) throws NumericError; evaluation
// errors such as division by zero propagate.

import { NumericError } from './errors.mjs';
import { parse } from './parser.mjs';
import { evaluate } from './evaluator.mjs';

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Dormand-Prince coefficients.
const A = [
  [],
  [1 / 5],
  [3 / 40, 9 / 40],
  [44 / 45, -56 / 15, 32 / 9],
  [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
  [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
];
const C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const FIFTH = A[6];
const ERROR = [71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40];

function finite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${name} must be a finite number`);
}

function toTree(expression) {
  if (typeof expression === 'string') {
    const tree = parse(expression);
    if (tree.type === 'def') throw new NumericError('cannot use a function definition as an expression');
    return tree;
  }
  if (expression === null || typeof expression !== 'object') throw new TypeError('equations must be strings or syntax trees');
  if (expression.type === 'def') throw new NumericError('cannot use a function definition as an expression');
  return expression;
}

const combine = (y, k, h, weights) => y.map((value, i) => value + h * weights.reduce((sum, w, j) => sum + w * k[j][i], 0));

export function solveOde(equations, options = {}) {
  if (options === null || typeof options !== 'object') throw new TypeError('options must be an object');
  const {
    from = 0,
    to,
    y0,
    variable = 'x',
    vars = {},
    functions = new Map(),
    tolerance = 1e-8,
    step,
    samples,
    maxSteps = 100000,
  } = options;

  const system = Array.isArray(equations);
  const trees = (system ? equations : [equations]).map(toTree);
  if (trees.length === 0) throw new TypeError('equations must not be empty');
  const n = trees.length;
  const names = options.names ?? (system ? trees.map((_, i) => `y${i + 1}`) : ['y']);
  if (!Array.isArray(names) || names.length !== n || !names.every((name) => typeof name === 'string' && IDENTIFIER.test(name))) {
    throw new TypeError(`names must be an array of ${n} identifier names`);
  }
  if (new Set([...names, variable]).size !== n + 1) throw new TypeError('the unknowns and the independent variable need different names');
  if (typeof variable !== 'string' || !IDENTIFIER.test(variable)) throw new TypeError('variable must be an identifier name');

  finite(from, 'from');
  if (to === undefined) throw new TypeError('to is required');
  finite(to, 'to');
  if (y0 === undefined) throw new TypeError('y0 is required');
  if (system !== Array.isArray(y0)) throw new TypeError(system ? 'y0 must be an array with one value per equation' : 'y0 must be a number for a single equation');
  const start = system ? y0 : [y0];
  if (start.length !== n) throw new TypeError(`y0 has ${start.length} values but there are ${n} equations`);
  start.forEach((value) => finite(value, 'y0 values'));
  if (!(tolerance > 0) || !Number.isFinite(tolerance)) throw new RangeError('tolerance must be a positive number');
  if (!Number.isInteger(maxSteps) || maxSteps < 1) throw new RangeError('maxSteps must be a positive integer');
  if (step !== undefined && samples !== undefined) throw new RangeError('step and samples cannot be used together');
  if (step !== undefined && (typeof step !== 'number' || !(step > 0) || !Number.isFinite(step))) throw new RangeError('step must be a positive number');
  if (samples !== undefined && (!Number.isInteger(samples) || samples < 1)) throw new RangeError('samples must be a positive integer');

  const scope = { ...vars };
  const f = (x, y) => {
    scope[variable] = x;
    names.forEach((name, i) => { scope[name] = y[i]; });
    return trees.map((tree) => {
      const value = evaluate(tree, scope, functions);
      if (!Number.isFinite(value)) throw new NumericError(`derivative is not finite at ${variable} = ${x}`);
      return value;
    });
  };
  const point = (x, y) => ({ x, y: system ? y.slice() : y[0] });
  const length = to - from;
  const direction = Math.sign(length);
  let evaluations = 0;
  const guard = () => {
    if (++evaluations > maxSteps * 7 + 7) throw new NumericError(`more than ${maxSteps} steps were needed`);
  };

  if (length === 0) return [point(from, start)];

  // One Dormand-Prince step of signed size h: the new state and a scaled error estimate.
  const attempt = (x, y, h) => {
    const k = [];
    for (let stage = 0; stage < 7; stage++) {
      const at = stage === 6 ? combine(y, k, h, FIFTH) : combine(y, k, h, A[stage]);
      guard();
      k.push(f(x + C[stage] * h, at));
    }
    const next = combine(y, k, h, FIFTH);
    let error = 0;
    for (let i = 0; i < n; i++) {
      const e = Math.abs(h * ERROR.reduce((sum, w, j) => sum + w * k[j][i], 0));
      error = Math.max(error, e / (tolerance * (1 + Math.max(Math.abs(y[i]), Math.abs(next[i])))));
    }
    return { next, error };
  };

  // Adaptive integration from x to target; `control.h` is the step size to try first.
  const advance = (x, y, target, control, record) => {
    while (x !== target) {
      const remaining = Math.abs(target - x);
      const h = Math.min(control.h, remaining);
      const { next, error } = attempt(x, y, direction * h);
      if (!next.every(Number.isFinite)) throw new NumericError(`the solution is not finite near ${variable} = ${x}`);
      const factor = Math.min(5, Math.max(0.2, 0.9 * error ** -0.2));
      if (error <= 1) {
        x = h === remaining ? target : x + direction * h;
        y = next;
        control.h = h === remaining ? Math.max(control.h, h * factor) : h * factor;
        if (record) record(x, y);
      } else {
        control.h = h * Math.max(0.2, factor);
        if (control.h < 1e-14 * Math.max(1, Math.abs(x))) {
          throw new NumericError(`the step size collapsed near ${variable} = ${x}; the solution may blow up there`);
        }
      }
    }
    return y;
  };

  const points = [point(from, start)];
  if (step !== undefined) {
    const count = Math.ceil(Math.abs(length) / step - 1e-12);
    if (count > maxSteps) throw new NumericError(`more than ${maxSteps} steps were needed`);
    const h = length / count;
    let y = start;
    for (let i = 1; i <= count; i++) {
      const x = i === count ? to : from + i * h;
      const xPrevious = from + (i - 1) * h;
      guard();
      const k1 = f(xPrevious, y);
      const k2 = f(xPrevious + h / 2, combine(y, [k1], h / 2, [1]));
      const k3 = f(xPrevious + h / 2, combine(y, [k2], h / 2, [1]));
      const k4 = f(x, combine(y, [k3], h, [1]));
      y = y.map((value, j) => value + (h / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
      if (!y.every(Number.isFinite)) throw new NumericError(`the solution is not finite near ${variable} = ${x}`);
      points.push(point(x, y));
    }
    return points;
  }

  const control = { h: Math.abs(length) / 100 };
  if (samples !== undefined) {
    let x = from;
    let y = start;
    for (let i = 1; i <= samples; i++) {
      const target = i === samples ? to : from + (i * length) / samples;
      y = advance(x, y, target, control, null);
      x = target;
      points.push(point(x, y));
    }
    return points;
  }
  advance(from, start, to, control, (x, y) => points.push(point(x, y)));
  return points;
}

// Covariance, correlation and least-squares fits of data points (xs[i], ys[i]).
//
// linearRegression fits a line; polyFit fits a polynomial of any degree up to 10 and returns
// it as coefficients, lowest degree first, ready for polyEvaluate, polyToString and polyRoots.
// polyFit solves the least-squares problem by QR factorization (Gram-Schmidt with a second
// pass) on x values rescaled to [-1, 1], so moderate degrees stay accurate.
//
// Arguments that are not arrays of finite numbers throw TypeError. Data that cannot be fitted
// (different lengths, too few points, all x values equal, constant data for a correlation)
// throws RegressionError, a CalcError.

import { mean } from './stats.mjs';
import { polyAdd, polyMultiply, polyEvaluate } from './polynomial.mjs';
import { RegressionError } from './errors.mjs';

const MAX_DEGREE = 10;

function series(values, name) {
  if (!Array.isArray(values)) throw new TypeError(`${name} must be an array`);
  if (!values.every((v) => typeof v === 'number' && Number.isFinite(v))) throw new TypeError(`${name} must contain only finite numbers`);
  return values;
}

function pairs(xs, ys, minimum = 2) {
  series(xs, 'xs');
  series(ys, 'ys');
  if (xs.length !== ys.length) throw new RegressionError(`xs has ${xs.length} values but ys has ${ys.length}`);
  if (xs.length < minimum) throw new RegressionError(`need at least ${minimum} points, got ${xs.length}`);
}

const sumOfSquares = (values, center) => values.reduce((sum, v) => sum + (v - center) ** 2, 0);

// Covariance of two series: the population covariance by default, the sample one (divided by
// n - 1) with { sample: true }.
export function covariance(xs, ys, { sample = false } = {}) {
  pairs(xs, ys, sample ? 2 : 1);
  const mx = mean(xs);
  const my = mean(ys);
  let sum = 0;
  for (let i = 0; i < xs.length; i++) sum += (xs[i] - mx) * (ys[i] - my);
  return sum / (xs.length - (sample ? 1 : 0));
}

// Pearson's correlation coefficient, from -1 to 1.
export function correlation(xs, ys) {
  pairs(xs, ys);
  const mx = mean(xs);
  const my = mean(ys);
  const sx = sumOfSquares(xs, mx);
  const sy = sumOfSquares(ys, my);
  if (sx === 0) throw new RegressionError('cannot correlate: the x values are all equal');
  if (sy === 0) throw new RegressionError('cannot correlate: the y values are all equal');
  let sxy = 0;
  for (let i = 0; i < xs.length; i++) sxy += (xs[i] - mx) * (ys[i] - my);
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sx * sy)));
}

// Coefficient of determination of a polynomial against the data: 1 for a perfect fit, 0 for no
// better than the mean (it can be negative for a fit that is worse than the mean).
export function rSquared(xs, ys, coefficients) {
  pairs(xs, ys, 1);
  const my = mean(ys);
  let residual = 0;
  for (let i = 0; i < xs.length; i++) residual += (ys[i] - polyEvaluate(coefficients, xs[i])) ** 2;
  const total = sumOfSquares(ys, my);
  if (total === 0) return residual === 0 ? 1 : 0;
  return 1 - residual / total;
}

// The best-fit line: { slope, intercept, r2 }.
export function linearRegression(xs, ys) {
  pairs(xs, ys);
  const mx = mean(xs);
  const my = mean(ys);
  const sx = sumOfSquares(xs, mx);
  if (sx === 0) throw new RegressionError('cannot fit a line: the x values are all equal');
  let sxy = 0;
  for (let i = 0; i < xs.length; i++) sxy += (xs[i] - mx) * (ys[i] - my);
  const slope = sxy / sx;
  const intercept = my - slope * mx;
  return { slope, intercept, r2: rSquared(xs, ys, [intercept, slope]) };
}

const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);

// Least squares for the columns of a design matrix, by QR with reorthogonalization.
function leastSquares(columns, y) {
  const m = columns.length;
  const q = columns.map((column) => column.slice());
  const r = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let j = 0; j < m; j++) {
    const original = Math.sqrt(dot(q[j], q[j]));
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < j; i++) {
        const projection = dot(q[i], q[j]);
        r[i][j] += projection;
        q[j] = q[j].map((v, k) => v - projection * q[i][k]);
      }
    }
    const norm = Math.sqrt(dot(q[j], q[j]));
    if (norm <= 1e-10 * original) throw new RegressionError('the points are too close to a lower-degree curve to fit this degree');
    r[j][j] = norm;
    q[j] = q[j].map((v) => v / norm);
  }
  const b = new Array(m).fill(0);
  for (let j = m - 1; j >= 0; j--) {
    let value = dot(q[j], y);
    for (let k = j + 1; k < m; k++) value -= r[j][k] * b[k];
    b[j] = value / r[j][j];
  }
  return b;
}

// The least-squares polynomial of the given degree (0 to 10): { coefficients, r2 }. It needs at
// least degree + 1 different x values; with exactly that many it passes through every point.
export function polyFit(xs, ys, degree = 1) {
  if (!Number.isInteger(degree)) throw new TypeError('degree must be an integer');
  if (degree < 0 || degree > MAX_DEGREE) throw new RegressionError(`degree must be between 0 and ${MAX_DEGREE}, got ${degree}`);
  pairs(xs, ys, 1);
  const distinct = new Set(xs).size;
  if (distinct < degree + 1) {
    throw new RegressionError(`a degree ${degree} fit needs at least ${degree + 1} different x values, got ${distinct}`);
  }
  const low = Math.min(...xs);
  const high = Math.max(...xs);
  const center = (low + high) / 2;
  const half = (high - low) / 2 || 1;
  const t = xs.map((x) => (x - center) / half);
  const columns = Array.from({ length: degree + 1 }, (_, k) => t.map((v) => v ** k));
  const b = leastSquares(columns, ys);
  // p(x) = sum of b[k] * ((x - center) / half)^k, expanded into powers of x by Horner's rule.
  const shift = [-center / half, 1 / half];
  let coefficients = [0];
  for (let k = degree; k >= 0; k--) coefficients = polyAdd(polyMultiply(coefficients, shift), [b[k]]);
  return { coefficients, r2: rSquared(xs, ys, coefficients) };
}

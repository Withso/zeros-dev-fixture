// Covariance, correlation and least-squares fitting.
//
//   covariance(xs, ys), correlation(xs, ys)         floating point
//   linearRegression(xs, ys)                        { slope, intercept, r2 }, floating point
//   fitPolynomial(xs, ys, degree)                   exact least squares: a Polynomial with Fraction coefficients
//   rSquared(xs, ys, polynomial)                    exact coefficient of determination, a Fraction

import { Fraction } from './fraction.mjs';
import { Matrix } from './matrix.mjs';
import { Polynomial } from './polynomial.mjs';

export const MAX_FIT_DEGREE = 30;

function checkPairs(xs, ys, minimum = 2) {
  if (!Array.isArray(xs) || !Array.isArray(ys)) throw new TypeError('Expected two arrays of numbers');
  if (xs.length !== ys.length) {
    throw new RangeError(`Expected arrays of the same length, got ${xs.length} and ${ys.length}`);
  }
  if (xs.length < minimum) throw new RangeError(`Expected at least ${minimum} points, got ${xs.length}`);
}

function checkNumbers(values) {
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new TypeError(`Expected only finite numbers, got ${String(v)}`);
    }
  }
}

const average = (values) => values.reduce((a, b) => a + b, 0) / values.length;

// Sums of centered products: [sxx, syy, sxy].
function centeredSums(xs, ys) {
  checkPairs(xs, ys);
  checkNumbers(xs);
  checkNumbers(ys);
  const mx = average(xs);
  const my = average(ys);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  xs.forEach((x, i) => {
    const dx = x - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  });
  return { sxx, syy, sxy, mx, my };
}

/** Population covariance, or the sample covariance (divide by n - 1) with { sample: true }. */
export function covariance(xs, ys, { sample = false } = {}) {
  const { sxy } = centeredSums(xs, ys);
  return sxy / (xs.length - (sample ? 1 : 0));
}

/** Pearson correlation coefficient, between -1 and 1. Throws RangeError if either array is constant. */
export function correlation(xs, ys) {
  const { sxx, syy, sxy } = centeredSums(xs, ys);
  if (sxx === 0 || syy === 0) throw new RangeError('Correlation is undefined when one of the arrays is constant');
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

/**
 * Ordinary least squares line y = slope * x + intercept. r2 is the share of the variance of y the line
 * explains (1 when every y is equal, since the line then fits exactly). Throws RangeError if every x is equal.
 */
export function linearRegression(xs, ys) {
  const { sxx, syy, sxy, mx, my } = centeredSums(xs, ys);
  if (sxx === 0) throw new RangeError('Cannot fit a line when every x is the same');
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r2: syy === 0 ? 1 : (sxy * sxy) / (sxx * syy) };
}

function exactPoints(xs, ys, minimum) {
  checkPairs(xs, ys, minimum);
  return { fx: xs.map((x) => Fraction.from(x)), fy: ys.map((y) => Fraction.from(y)) };
}

/**
 * The exact least-squares polynomial of the given degree through the points (the normal equations,
 * solved with Fractions). With degree + 1 distinct x values it interpolates exactly. Needs at least
 * degree + 1 distinct x values.
 */
export function fitPolynomial(xs, ys, degree) {
  if (!Number.isInteger(degree) || degree < 0 || degree > MAX_FIT_DEGREE) {
    throw new RangeError(`Expected an integer degree from 0 to ${MAX_FIT_DEGREE}`);
  }
  const { fx, fy } = exactPoints(xs, ys, 1);
  if (new Set(fx.map(String)).size < degree + 1) {
    throw new RangeError(`Need at least ${degree + 1} distinct x values to fit degree ${degree}`);
  }
  const power = (x, k) => x.pow(k);
  const sums = Array.from({ length: 2 * degree + 1 }, (_, k) => fx.reduce((acc, x) => acc.add(power(x, k)), new Fraction(0n)));
  const rhs = Array.from({ length: degree + 1 }, (_, k) => fx.reduce((acc, x, i) => acc.add(power(x, k).mul(fy[i])), new Fraction(0n)));
  const normal = new Matrix(Array.from({ length: degree + 1 }, (_, i) => Array.from({ length: degree + 1 }, (__, j) => sums[i + j])));
  const solution = normal.solve(rhs);
  return new Polynomial(Array.from({ length: degree + 1 }, (_, i) => solution.get(i, 0)));
}

/** Exact R^2 = 1 - (residual sum of squares) / (total sum of squares) of a Polynomial model, as a Fraction. */
export function rSquared(xs, ys, model) {
  if (!(model instanceof Polynomial)) throw new TypeError('Expected a Polynomial');
  const { fx, fy } = exactPoints(xs, ys, 2);
  const mean = fy.reduce((a, b) => a.add(b), new Fraction(0n)).div(new Fraction(BigInt(fy.length)));
  let residual = new Fraction(0n);
  let total = new Fraction(0n);
  fx.forEach((x, i) => {
    const miss = fy[i].sub(model.evaluate(x));
    const spread = fy[i].sub(mean);
    residual = residual.add(miss.mul(miss));
    total = total.add(spread.mul(spread));
  });
  if (total.isZero()) throw new RangeError('R^2 is undefined when every y is the same');
  return new Fraction(1n).sub(residual.div(total));
}
